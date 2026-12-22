document.addEventListener("DOMContentLoaded", () => {
  const bulkForm = document.getElementById("bulk-add-form");
  const feedback = document.getElementById("bulk-add-feedback");
  const loadingBar = document.getElementById("loading-bar");
  const emptyCartMessage = document.querySelector(".empty-cart-message");
  const AJAX_URL = "/wp-admin/admin-ajax.php";

  if (!bulkForm) return;

  // showFeedback / refreshCartTable / updatePricesByTier live in cart-ajax.js and
  // cart-pricing.js. Call them through window with a guard so a script that is
  // late or failed to load can't throw a ReferenceError that gets reported to the
  // user as a failed add/clear when the server actually succeeded.
  function say(message) {
    if (typeof window.showFeedback === "function") {
      window.showFeedback(message);
    } else if (feedback) {
      feedback.innerHTML = message;
    }
  }

  async function refreshCartTable() {
    if (typeof window.refreshCartTable === "function") await window.refreshCartTable();
  }

  async function updatePricesByTier() {
    if (typeof window.updatePricesByTier === "function") await window.updatePricesByTier();
  }

  async function refreshCartCount() {
    try {
      const res = await fetch(`${AJAX_URL}?action=get_cart_count`, { credentials: "same-origin" });
      const data = await res.json();
      const el = document.getElementById("cart-count");
      if (el && data.success && data.data?.count !== undefined) {
        el.textContent = data.data.count;
      }
    } catch (err) {
      console.error("Error refreshing cart count", err);
    }
  }

  // Send a small failure report to the server (no personal data) so failures
  // show up in the origin log even when the user can't capture them. cf-ray lets
  // the request be found in Cloudflare; cf-mitigated=challenge means Cloudflare
  // answered with a security challenge instead of WordPress.
  function reportFailure(info) {
    try {
      // Plain text only: a challenge/error page snippet contains "<html>", which
      // Wordfence blocks as XSS in a POST body (403), losing the report itself.
      const clean = {};
      Object.entries(info).forEach(([k, v]) => {
        clean[k] = String(v).replace(/[<>]/g, " ");
      });
      const body = new URLSearchParams({ action: "gws_log_client_error", ...clean });
      if (navigator.sendBeacon) {
        navigator.sendBeacon(AJAX_URL, body);
      } else {
        fetch(AJAX_URL, { method: "POST", body, keepalive: true, credentials: "same-origin" });
      }
    } catch (_) {
      // reporting must never break the page
    }
  }

  // POST to admin-ajax and parse JSON. On any failure the thrown error carries
  // `.status` (HTTP status, 0 for a network failure) and `.kind`, and the
  // console gets the status, content type and the start of the body. A non-JSON
  // body (e.g. a firewall/CDN block page or a PHP fatal page) is the usual
  // cause of a generic "Error ..." message, so that is what gets logged.
  async function postAjax(params) {
    let res;
    try {
      res = await fetch(AJAX_URL, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(params),
      });
    } catch (err) {
      console.error(`[${params.action}] network error`, err);
      reportFailure({ for: params.action, status: 0, kind: "network" });
      const e = new Error("Network error");
      e.status = 0;
      e.kind = "network";
      throw e;
    }

    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (_) {
      // not JSON: handled below
    }

    if (data === null || !res.ok) {
      const snippet = text.replace(/\s+/g, " ").slice(0, 200);
      console.error(
        `[${params.action}] HTTP ${res.status} ${res.headers.get("content-type") || ""} ` +
          `${data === null ? "(non-JSON response)" : ""} ${snippet}`
      );
      const mitigated = res.headers.get("cf-mitigated") || "";
      const isChallenge =
        mitigated === "challenge" || /just a moment|challenge-platform|cf-chl/i.test(text.slice(0, 5000));
      const kind = isChallenge ? "challenge" : data === null ? "non-json" : "http";
      reportFailure({
        for: params.action,
        status: res.status,
        kind,
        ctype: res.headers.get("content-type") || "",
        ray: res.headers.get("cf-ray") || "",
        mitigated,
        snippet,
      });
      const e = new Error(data === null ? "Non-JSON response" : "Bad response");
      e.status = res.status;
      e.kind = kind;
      e.data = data;
      throw e;
    }

    return data;
  }

  function errorMessage(prefix, err) {
    if (err && err.kind === "challenge") return `${prefix}: a security check interrupted the request. Refresh the page and try again.`;
    if (err && err.kind === "network") return `${prefix} (network error). Check your connection and try again.`;
    if (err && err.status) return `${prefix} (HTTP ${err.status}). Try again.`;
    return `${prefix}. Try again.`;
  }

  // Refresh the UI after the server has already done the work. If this fails the
  // add/clear itself worked, so reload instead of reporting an error.
  async function refreshUi(afterTable) {
    try {
      await refreshCartTable();
      await refreshCartCount();
      if (afterTable) await afterTable();
    } catch (err) {
      console.error("Cart refresh failed after a successful request; reloading", err);
      window.location.reload();
      return false;
    }
    return true;
  }

  // Function to refresh cart table when items are added
  bulkForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const textarea = document.getElementById("bulk-parts");
    const partNumbers = textarea.value
      .split("\n")
      .map((p) => p.trim())
      .filter(Boolean);
    // Validate input
    if (partNumbers.length === 0) {
      say("Please enter at least one part number.");
      return;
    }
    // Show loading state
    if (emptyCartMessage) emptyCartMessage.style.display = "none";
    if (loadingBar) loadingBar.classList.add("loading");

    // Send AJAX request to add parts
    try {
      const data = await postAjax({
        action: "bulk_add_to_cart",
        parts: JSON.stringify(partNumbers),
      });

      // Handle response and update UI accordingly
      if (data.success) {
        const result = data.data || data;

        let messageHtml = "";
        if (result.not_found?.length) {
          messageHtml += `<span style="color:#fd978d; font-style:italic; font-size: 12px;">Products not found: ${result.not_found.join(", ")}. Please verify these part numbers.</span>`;
        }

        if (!messageHtml) {
          messageHtml = result.message || "No valid parts found.";
        }

        textarea.value = "";
        if (await refreshUi()) {
          // Display feedback after table updates
          say(messageHtml);
        }
      } else {
        say(data.data?.message || data.message || "Something went wrong.");
      }
    } catch (err) {
      say(errorMessage("Error adding products", err));
    } finally {
      if (loadingBar) loadingBar.classList.remove("loading");
    }
  });

  // Clear cart functionality
  const clearBtn = document.getElementById("clear-cart");
  if (clearBtn) {
    clearBtn.addEventListener("click", async () => {
      if (!confirm("Are you sure you want to clear all items from the quote?")) return;

      say("Clearing quote...");

      try {
        const data = await postAjax({ action: "clear_cart" });

        if (data.success) {
          say("Quote cleared.");
          try {
            await refreshCartTable();
            await updatePricesByTier();
          } catch (err) {
            console.error("Cart refresh failed after clearing; reloading", err);
            window.location.reload();
          }
        } else {
          say("Could not clear quote.");
        }
      } catch (err) {
        say(errorMessage("Error clearing quote", err));
      }
    });
  }
});
