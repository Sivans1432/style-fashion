export function showToast(message, type = "info") {
  const root = document.getElementById("toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(8px)";
    el.style.transition = "all 0.25s ease";
    setTimeout(() => el.remove(), 250);
  }, 3200);
}

export function openModal(title, bodyHtml, onMount) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-mask" id="active-modal-mask">
      <div class="modal-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
          <h3 class="font-display" style="font-size:1.65rem;">${title}</h3>
          <button class="btn btn-outline btn-sm" id="modal-close-btn">✕</button>
        </div>
        <div id="modal-body-slot">${bodyHtml}</div>
      </div>
    </div>
  `;
  const close = () => {
    root.innerHTML = "";
  };
  document.getElementById("modal-close-btn").onclick = close;
  document.getElementById("active-modal-mask").onclick = (e) => {
    if (e.target.id === "active-modal-mask") close();
  };
  if (onMount) onMount(close);
  return close;
}
