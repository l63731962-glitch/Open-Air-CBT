/* =====================================================================
   Payment / activation page.
   * "Pay with Paystack": asks the server for a Paystack checkout address (one payment of N5,000) and goes there.
   * "Activate with key":  sends the key to the server; if it is valid the account is activated for life.
   * If the student is already activated, we make sure THIS device holds its signed licence (for offline use).
   ===================================================================== */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const page = $("billing");

  // Already activated? Save the licence on this device so it works offline.
  if (page.dataset.activated === "1") OA.loadMe();

  function show(boxId, text) {
    const box = $(boxId);
    if (!box) return;
    box.textContent = text || "";
    box.classList.toggle("hidden", !text);
  }

  // ----- Pay with Paystack -----
  const payBtn = $("pay-btn");
  if (payBtn) {
    const label = payBtn.innerHTML;
    payBtn.addEventListener("click", async () => {
      payBtn.disabled = true; show("pay-error", "");
      payBtn.innerHTML = OA.icon("Loader2", 18, "spin") + " Opening Paystack…";
      try {
        const res = await OA.api("/api/paystack/initialize", { body: { deviceId: await OA.deviceId() } });
        if (res.status === 409) { window.location.reload(); return; }       // already activated
        if (!res.ok || !res.data.url) throw new Error(res.data.error || "Could not start the payment.");
        window.location.href = res.data.url;                                 // Paystack's own checkout page
      } catch (err) {
        show("pay-error", err.message || "Network problem. Try again.");
        payBtn.disabled = false; payBtn.innerHTML = label;
      }
    });
  }

  // ----- TOKLAK Pro (N2,000 for 30 days) -----
  const proBtn = $("pro-btn");
  if (proBtn) {
    const label = proBtn.innerHTML;
    proBtn.addEventListener("click", async () => {
      proBtn.disabled = true; show("pro-error", "");
      proBtn.innerHTML = OA.icon("Loader2", 18, "spin") + " Opening Paystack…";
      try {
        const res = await OA.api("/api/paystack/initialize", { body: { purpose: "pro", deviceId: await OA.deviceId() } });
        if (!res.ok || !res.data.url) throw new Error(res.data.error || "Could not start the payment.");
        window.location.href = res.data.url;
      } catch (err) {
        show("pro-error", err.message || "Network problem. Try again.");
        proBtn.disabled = false; proBtn.innerHTML = label;
      }
    });
  }

  // ----- Activation key or Pro key -----
  const keyForm = $("key-form");
  if (keyForm) {
    const input = $("key-input"), button = $("key-btn");
    input.addEventListener("input", () => { button.disabled = input.value.trim().length < 8; });
    keyForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      button.disabled = true; show("key-error", "");
      button.innerHTML = OA.icon("Loader2", 18, "spin") + " Checking…";
      try {
        const res = await OA.api("/api/activate-key", { body: { code: input.value, deviceId: await OA.deviceId() } });
        if (!res.ok) throw new Error(res.data.error || "That key did not work.");
        if (res.data.already) throw new Error("Your account is already activated, so this activation key was not used. Give it to someone else.");
        await OA.saveLicense(res.data.license);        // the signed licence for this device
        await OA.loadMe();
        if (res.data.pro) { window.location.href = "/pro"; return; }
        window.location.reload();                      // the page now shows "activated"
      } catch (err) {
        show("key-error", err.message || "Network problem. Try again.");
        button.disabled = false; button.textContent = "Use key";
      }
    });
  }
})();
