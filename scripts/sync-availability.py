#!/usr/bin/env python3
"""同步 Google 日曆忙碌時段到 availability.json。

來源是公開 ICS（CALENDAR_ICS_URL 環境變數），不是私人日曆 API。
只用 Python 標準庫，沒有額外依賴。

用法（本機測試）：
  CALENDAR_ICS_URL="<Google 日曆公開 ICS 連結>" \
    python3 scripts/sync-availability.py --out availability.json

用法（GitHub Action）：
  CALENDAR_ICS_URL 來自 GitHub Secrets，不要寫死在程式碼或 workflow。

前提：
  日曆必須在 Google 日曆設定裡設為「公開」，且建議只公開
  「僅顯示忙碌／空閒」，不要公開活動詳情。設好之後 ICS 才抓得到；
  沒設公開時 Google 會回 404，本腳本會直接失敗、不寫檔、不 commit，
  讓 Action 顯示錯誤而不是把 availability.json 清空。

限制（請見 README）：
  - 輸出不含行程標題：SUMMARY 刻意不讀、不寫進 availability.json，
    只有日期與起迄時間，避免行程名稱同步到公開網站。
  - 全天事件（DTSTART 只有日期）會跳過，因為它不是一段可預約時段。
  - RRULE 只簡單展開 FREQ=DAILY / WEEKLY，搭配 COUNT / UNTIL / INTERVAL /
    BYDAY；FREQ=MONTHLY / YEARLY 等複雜規則不會展開，會在 stderr 註明
    並跳過該事件，不要假裝有處理。
  - 跨午夜的事件會按日期拆成每天一段，方便預約表單按日期擋時段。
  - 只取未來 30 天內的時段，過去的時段不會留下來。
"""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.request
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Asia/Taipei")
WINDOW_DAYS = 30
MAX_OCCURRENCES = 200


def _unfold(text: str) -> list[str]:
    """把 ICS 的摺疊行（續行以空白或 Tab 開頭）展開。"""
    lines: list[str] = []
    for raw in text.splitlines():
        if raw[:1] in (" ", "\t") and lines:
            lines[-1] += raw[1:]
        else:
            lines.append(raw)
    return lines


def _parse_datetime(value: str, params: dict[str, str]):
    """回傳 (datetime | date | None, is_all_day)。

    - 20261210 -> 全天，date
    - 20261210T190000Z -> UTC datetime
    - 20261210T190000 + TZID=Asia/Taipei -> 該時區 datetime
    - 20261210T190000（無 TZID、無 Z）-> 視為 Asia/Taipei 當地時間
    """
    value = value.strip()
    if re.fullmatch(r"\d{8}", value):
        return date(int(value[0:4]), int(value[4:6]), int(value[6:8])), True
    m = re.fullmatch(r"(\d{8})T(\d{6})(Z)?", value)
    if not m:
        return None, False
    y, mo, d = int(m.group(1)[0:4]), int(m.group(1)[4:6]), int(m.group(1)[6:8])
    hh, mm, ss = int(m.group(2)[0:2]), int(m.group(2)[2:4]), int(m.group(2)[4:6])
    if m.group(3) == "Z":
        return datetime(y, mo, d, hh, mm, ss, tzinfo=timezone.utc), False
    tzid = params.get("TZID")
    if tzid:
        try:
            tz = ZoneInfo(tzid)
        except Exception:
            tz = TZ
        return datetime(y, mo, d, hh, mm, ss, tzinfo=tz), False
    return datetime(y, mo, d, hh, mm, ss, tzinfo=TZ), False


def _to_taipei(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=TZ)
    return dt.astimezone(TZ)


def _parse_rrule(value: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for part in value.split(";"):
        if "=" in part:
            k, v = part.split("=", 1)
            out[k] = v
    return out


def _expand_rrule(start: datetime, end: datetime, rrule: dict[str, str],
                  window_start: datetime, window_end: datetime):
    """只展開 DAILY / WEEKLY，其他回傳空並由呼叫端記錄限制。"""
    freq = rrule.get("FREQ", "")
    if freq not in ("DAILY", "WEEKLY"):
        return []
    interval = int(rrule.get("INTERVAL", "1") or "1")
    count = int(rrule["COUNT"]) if rrule.get("COUNT") else None
    until_raw = rrule.get("UNTIL")
    until = None
    if until_raw:
        parsed, _ = _parse_datetime(until_raw, {})
        if isinstance(parsed, datetime):
            until = _to_taipei(parsed)
        elif isinstance(parsed, date):
            until = datetime.combine(parsed, time.max, tzinfo=TZ)

    duration = end - start
    occurrences: list[tuple[datetime, datetime]] = []
    byday: set[int] | None = None
    if freq == "WEEKLY" and rrule.get("BYDAY"):
        # MO=0 ... SU=6
        mapping = {"MO": 0, "TU": 1, "WE": 2, "TH": 3, "FR": 4, "SA": 5, "SU": 6}
        byday = {mapping[x] for x in rrule["BYDAY"].split(",") if x in mapping}

    # 以天為單位往前掃描，30 天視窗內最多 200 次，夠用且不會無限展開。
    cur = start
    made = 0
    # 為了支援 BYDAY，從開始那週的週一掃起會更簡單，但這裡用逐日掃描：
    # 每天檢查是否符合間隔與星期，符合才算一次。
    day = start.replace(hour=start.hour, minute=start.minute, second=start.second)
    # 逐日掃描的基準日從 start 的日期開始
    scan = datetime.combine(start.date(), start.time(), tzinfo=start.tzinfo)
    days_scanned = 0
    while scan <= window_end and days_scanned < 400 and made < MAX_OCCURRENCES:
        if count is not None and made >= count:
            break
        if until is not None and scan > until:
            break
        # 間隔：從 start 日期起算的天數差
        delta_days = (scan.date() - start.date()).days
        if freq == "DAILY":
            ok = delta_days % interval == 0
        else:  # WEEKLY
            weeks = delta_days // 7
            ok = weeks % interval == 0 and (byday is None or scan.weekday() in byday)
            # 若沒有 BYDAY，預設就是 start 那個星期幾
            if byday is None:
                ok = weeks % interval == 0 and scan.weekday() == start.weekday()
        if ok:
            occ_start = datetime.combine(scan.date(), start.time(), tzinfo=start.tzinfo)
            # 跳過比原始開始時間還早的（BYDAY 掃描時可能出現）
            if occ_start >= start:
                occ_end = occ_start + duration
                if occ_end > window_start and occ_start < window_end:
                    occurrences.append((occ_start, occ_end))
                made += 1
        scan += timedelta(days=1)
        days_scanned += 1
    return occurrences


def parse_ics(text: str, now_taipei: datetime):
    """解析 ICS，回傳 busy 列表（已按日期時間排序）。"""
    window_start = now_taipei
    window_end = now_taipei + timedelta(days=WINDOW_DAYS)
    busy: list[dict[str, str]] = []
    skipped_all_day = 0
    skipped_rrule = 0

    in_event = False
    props: dict[str, str] = {}
    prop_params: dict[str, dict[str, str]] = {}

    def flush_event():
        nonlocal skipped_all_day, skipped_rrule
        if not props:
            return
        start_raw = props.get("DTSTART")
        end_raw = props.get("DTEND")
        if not start_raw:
            return
        start_parsed, start_all_day = _parse_datetime(start_raw, prop_params.get("DTSTART", {}))
        if start_all_day or start_parsed is None:
            skipped_all_day += 1
            return
        if end_raw:
            end_parsed, _ = _parse_datetime(end_raw, prop_params.get("DTEND", {}))
            # 注意：datetime 是 date 的子類，所以不能用 isinstance(..., date)
            # 來判斷全天事件，要用 type() 精確判斷。
            if end_parsed is None or type(end_parsed) is date:
                return
        else:
            # 沒有 DTEND：用 DURATION（若有）否則預設 1 小時
            dur_raw = props.get("DURATION", "")
            m = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?", dur_raw)
            if m:
                end_parsed = start_parsed + timedelta(hours=int(m.group(1) or 0), minutes=int(m.group(2) or 0))
            else:
                end_parsed = start_parsed + timedelta(hours=1)

        start_t = _to_taipei(start_parsed)
        end_t = _to_taipei(end_parsed)
        if end_t <= start_t:
            return
        # 隱私原則（第四批修復）：輸出不寫行程標題。SUMMARY 刻意不讀、
        # 不寫進 availability.json，網站上只顯示時間＋「已有安排」，
        # 即使日曆設成公開詳情也不會把行程名稱同步到公開網站。

        rrule_raw = props.get("RRULE")
        occurrences: list[tuple[datetime, datetime]] = []
        if rrule_raw:
            rrule = _parse_rrule(rrule_raw)
            if rrule.get("FREQ") not in ("DAILY", "WEEKLY"):
                skipped_rrule += 1
                print(f"跳過不支援的 RRULE：FREQ={rrule.get('FREQ')}（{start_t.date()} {start_t.strftime('%H:%M')}）", file=sys.stderr)
                return
            occurrences = _expand_rrule(start_t, end_t, rrule, window_start, window_end)
        else:
            occurrences = [(start_t, end_t)]

        for occ_start, occ_end in occurrences:
            if occ_end <= window_start or occ_start >= window_end:
                continue
            # 跨午夜：按日期拆開
            cur = occ_start
            while cur < occ_end:
                day_end = datetime.combine(cur.date() + timedelta(days=1), time.min, tzinfo=TZ)
                seg_end = min(occ_end, day_end)
                busy.append({
                    "date": cur.date().isoformat(),
                    "start": cur.strftime("%H:%M"),
                    "end": seg_end.strftime("%H:%M") if seg_end.date() == cur.date() else "24:00",
                })
                cur = seg_end

    for line in _unfold(text):
        if line == "BEGIN:VEVENT":
            in_event = True
            props = {}
            prop_params = {}
            continue
        if line == "END:VEVENT":
            if in_event:
                flush_event()
            in_event = False
            props = {}
            prop_params = {}
            continue
        if not in_event:
            continue
        if ":" not in line:
            continue
        # 屬性可能帶參數，例如 DTSTART;TZID=Asia/Taipei:20261210T190000
        head, _, value = line.partition(":")
        # 值裡可能有冒號（例如 URL），partition 只切第一個冒號會有問題：
        # 但 ICS 屬性行格式是 NAME;PARAMS:VALUE，第一個冒號就是分隔點，
        # 因為參數值裡不會有未轉義的冒號，所以這樣切是正確的。
        # 不過 SUMMARY 的值可能含冒號，partition 保留後面的冒號是對的，
        # 因為 partition 只切第一個。
        name = head.split(";")[0]
        params: dict[str, str] = {}
        for part in head.split(";")[1:]:
            if "=" in part:
                k, v = part.split("=", 1)
                params[k] = v
        # 多行 SUMMARY 等：同一屬性出現多次時取最後一個
        props[name] = value
        prop_params[name] = params
        # DTSTART/DTEND 的值在上面已存；_parse_datetime 時用 prop_params

    busy.sort(key=lambda b: (b["date"], b["start"], b["end"]))
    # 同一天同一時段重複出現時去重
    deduped: list[dict[str, str]] = []
    seen: set[tuple[str, str, str]] = set()
    for item in busy:
        key = (item["date"], item["start"], item["end"])
        if key not in seen:
            seen.add(key)
            deduped.append(item)
    if skipped_all_day:
        print(f"跳過 {skipped_all_day} 筆全天事件", file=sys.stderr)
    if skipped_rrule:
        print(f"跳過 {skipped_rrule} 筆不支援的 RRULE 事件", file=sys.stderr)
    return deduped


def fetch_ics(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "mei-availability-sync/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        if resp.status != 200:
            raise RuntimeError(f"抓 ICS 失敗：HTTP {resp.status}")
        raw = resp.read()
    # ICS 正常是 UTF-8；若不是，用 errors=replace 避免整檔失敗
    return raw.decode("utf-8", errors="replace")


def main(argv: list[str]) -> int:
    import argparse

    parser = argparse.ArgumentParser(description="同步 Google 日曆到 availability.json")
    parser.add_argument("--out", default="availability.json", help="輸出檔案路徑")
    parser.add_argument("--ics-file", default=None, help="本機測試用：直接讀 ICS 檔案，不抓 URL")
    args = parser.parse_args(argv)

    if args.ics_file:
        text = Path(args.ics_file).read_text(encoding="utf-8", errors="replace")
    else:
        url = os.environ.get("CALENDAR_ICS_URL", "").strip()
        if not url:
            print("錯誤：沒有設定 CALENDAR_ICS_URL 環境變數", file=sys.stderr)
            print("請在 GitHub Secrets 新增 CALENDAR_ICS_URL，值是 Google 日曆公開 ICS 連結。", file=sys.stderr)
            return 2
        try:
            text = fetch_ics(url)
        except Exception as exc:  # noqa: BLE001 - 要把原因寫清楚給 Action log
            print(f"錯誤：抓 ICS 失敗：{exc}", file=sys.stderr)
            print("可能原因：日曆尚未設為公開，或 Secret 裡的連結錯誤。", file=sys.stderr)
            print("請檢查 Google 日曆設定：公開「僅顯示忙碌／空閒」，再複製公開 ICS 連結。", file=sys.stderr)
            return 2

    # 檢查是否抓到錯誤頁（Google 404 會回 HTML，不是 ICS）
    if "<html" in text[:500].lower() and "BEGIN:VCALENDAR" not in text:
        print("錯誤：抓到的不是 ICS，可能是 404 錯誤頁。日曆尚未設為公開。", file=sys.stderr)
        return 2
    if "BEGIN:VCALENDAR" not in text:
        print("錯誤：抓到的內容不是 ICS 格式。", file=sys.stderr)
        return 2

    now_taipei = datetime.now(TZ)
    busy = parse_ics(text, now_taipei)
    out = {
        "updated": now_taipei.date().isoformat(),
        "timezone": "Asia/Taipei",
        "busy": busy,
        "note": "由 GitHub Action 每 15 分鐘自動同步 Google 日曆公開忙碌時段產生。預約表單與可預約時段清單都讀這個檔案。",
    }
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"寫入 {out_path}：{len(busy)} 筆忙碌時段（未來 {WINDOW_DAYS} 天）")
    for item in busy:
        print(f"  {item['date']} {item['start']}-{item['end']} 已有安排")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
