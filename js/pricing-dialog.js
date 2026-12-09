// 計價細節視窗模組：集中管理半日、全天與各服務級距的開關行為。
export function initPricingDialog() {
  const dialog = document.getElementById("plansDialog");
  const openButton = document.getElementById("openPlans");
  const closeButton = document.getElementById("closePlans");

  if (!dialog || !openButton || !closeButton) return;

  openButton.addEventListener("click", () => dialog.showModal());
  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}
