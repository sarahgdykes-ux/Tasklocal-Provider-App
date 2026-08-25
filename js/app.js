import { supabase } from "./supabaseClient.js";

const SERVICE_CATEGORIES = ["cleaning", "handyman", "moving", "custom"];

/** ---------- small DOM helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** ---------- app state ---------- */
const state = {
  session: null,
  provider: null, // row from public.providers for the signed-in user
  listings: [],
  bookings: [], // enriched with listing info
  reviews: [],
};

function randomDigits(n) {
  return Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");
}

/** ================= AUTH ================= */

const authView = $("#auth-view");
const appRoot = $("#app-root");

function showAuthError(msg) {
  const box = $("#auth-error");
  box.textContent = msg;
  box.hidden = !msg;
}

$("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showAuthError("");
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  const mode = $("#auth-form").dataset.mode; // 'signin' | 'signup'

  if (!email || !password) {
    showAuthError("Enter an email and password.");
    return;
  }

  const submitBtn = $("#auth-submit");
  submitBtn.disabled = true;
  try {
    if (mode === "signup") {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      if (data.session) {
        await onSignedIn(data.session);
      } else {
        showAuthError("Account created. Check your email to confirm, then sign in.");
        setAuthMode("signin");
      }
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await onSignedIn(data.session);
    }
  } catch (err) {
    showAuthError(err.message || "Something went wrong.");
  } finally {
    submitBtn.disabled = false;
  }
});

function setAuthMode(mode) {
  $("#auth-form").dataset.mode = mode;
  $("#auth-submit").textContent = mode === "signup" ? "Create account" : "Sign in";
  $("#auth-toggle").textContent =
    mode === "signup" ? "Already have an account? Sign in" : "New provider? Create an account";
  $("#auth-title").textContent = mode === "signup" ? "Create your provider account" : "Provider sign in";
}

$("#auth-toggle").addEventListener("click", () => {
  const current = $("#auth-form").dataset.mode;
  setAuthMode(current === "signup" ? "signin" : "signup");
  showAuthError("");
});

$("#sign-out").addEventListener("click", async () => {
  await supabase.auth.signOut();
  state.session = null;
  state.provider = null;
  appRoot.hidden = true;
  authView.hidden = false;
  $("#auth-form").reset();
  setAuthMode("signin");
});

async function onSignedIn(session) {
  state.session = session;
  authView.hidden = true;
  appRoot.hidden = false;
  await loadOrCreateProvider();
  await refreshAll();
  showView("profile");
}

/** ================= PROVIDER PROFILE ================= */

async function loadOrCreateProvider() {
  const userId = state.session.user.id;
  const { data, error } = await supabase.from("providers").select("*").eq("user_id", userId).maybeSingle();
  if (error) {
    console.error(error);
    return;
  }
  if (data) {
    state.provider = data;
  } else {
    // First sign-in: create a provider profile row with a generated provider_id.
    let created = null;
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      const providerId = `prov_${randomDigits(5)}`;
      const { data: inserted, error: insertErr } = await supabase
        .from("providers")
        .insert({
          provider_id: providerId,
          user_id: userId,
          email: state.session.user.email,
          display_name: state.session.user.email.split("@")[0],
        })
        .select()
        .single();
      if (!insertErr) created = inserted;
      else if (insertErr.code !== "23505") {
        console.error(insertErr);
        break;
      }
    }
    state.provider = created;
  }
  renderProfile();
  renderSidebarProfile();
}

function renderSidebarProfile() {
  $("#sidebar-name").textContent = state.provider?.display_name || state.session.user.email;
  $("#sidebar-id").textContent = state.provider?.provider_id || "";
}

function renderProfile() {
  if (!state.provider) return;
  $("#profile-display-name").value = state.provider.display_name || "";
  $("#profile-email").value = state.provider.email || state.session.user.email || "";
  $("#profile-bio").value = state.provider.bio || "";
  $("#profile-id-display").textContent = state.provider.provider_id;
}

$("#profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const updates = {
    display_name: $("#profile-display-name").value.trim(),
    email: $("#profile-email").value.trim(),
    bio: $("#profile-bio").value.trim(),
  };
  const { data, error } = await supabase
    .from("providers")
    .update(updates)
    .eq("provider_id", state.provider.provider_id)
    .select()
    .single();
  const successBox = $("#profile-success");
  if (error) {
    successBox.hidden = true;
    alert("Could not save profile: " + error.message);
    return;
  }
  state.provider = data;
  renderSidebarProfile();
  successBox.hidden = false;
  setTimeout(() => (successBox.hidden = true), 2500);
});

/** ================= SERVICES (Listings) ================= */

async function loadListings() {
  if (!state.provider) return;
  const { data, error } = await supabase
    .from("Listings")
    .select("*")
    .eq("provider_id", state.provider.provider_id)
    .order("listing_id", { ascending: true });
  if (error) {
    console.error(error);
    return;
  }
  state.listings = data || [];
}

function renderListings() {
  const grid = $("#listing-grid");
  if (!state.listings.length) {
    grid.innerHTML = '<div class="empty">You have no service listings yet. Create one to get started.</div>';
    return;
  }
  grid.innerHTML = state.listings
    .map(
      (listing) => `
      <article class="listing" data-id="${esc(listing.listing_id)}">
        <span class="tag">${esc(listing.service_type)}</span>
        <span class="status">Active</span>
        <h2>${esc(listing.title)}</h2>
        <p class="rate">$${Number(listing.hourly_rate).toFixed(2)} <small>/ hour</small></p>
        <p class="listing-desc">${esc(listing.description || "")}</p>
        <p class="listing-slots"><strong>${(listing.availability_slots || []).length}</strong> availability slot(s)</p>
        <div class="booking-actions">
          <button class="secondary" type="button" data-action="edit-listing" data-id="${esc(listing.listing_id)}">Edit</button>
          <button class="secondary decline" type="button" data-action="delete-listing" data-id="${esc(listing.listing_id)}">Delete</button>
        </div>
      </article>`
    )
    .join("");
}

$("#listing-grid").addEventListener("click", async (event) => {
  const btn = event.target.closest("button[data-action]");
  if (!btn) return;
  const id = btn.dataset.id;
  if (btn.dataset.action === "edit-listing") {
    loadListingIntoForm(id);
    showView("create");
  } else if (btn.dataset.action === "delete-listing") {
    if (!confirm("Delete this listing? This cannot be undone.")) return;
    const { error } = await supabase.from("Listings").delete().eq("listing_id", id);
    if (error) {
      alert("Could not delete listing: " + error.message);
      return;
    }
    await loadListings();
    renderListings();
  }
});

function loadListingIntoForm(listingId) {
  const listing = state.listings.find((l) => l.listing_id === listingId);
  if (!listing) return;
  $("#listing-form").dataset.editingId = listingId;
  $("#form-title-eyebrow").textContent = "Edit service";
  $("#form-title-h1").textContent = "Edit Listing";
  $("#service_type").value = listing.service_type;
  $("#title").value = listing.title;
  $("#description").value = listing.description || "";
  $("#hourly_rate").value = listing.hourly_rate;

  const list = $("#availability-list");
  list.innerHTML = "";
  const slots = listing.availability_slots && listing.availability_slots.length ? listing.availability_slots : [""];
  slots.forEach((iso) => list.appendChild(makeAvailabilityRow(iso)));
}

function makeAvailabilityRow(iso) {
  const row = document.createElement("div");
  row.className = "availability-row";
  let date = "";
  let time = "";
  if (iso) {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
    if (m) {
      date = m[1];
      time = m[2];
    }
  }
  row.innerHTML = `
    <input class="avail-date" type="date" aria-label="Availability date" value="${esc(date)}" />
    <input class="avail-time" type="time" aria-label="Availability time" value="${esc(time)}" />
    <button class="secondary remove-slot" type="button" aria-label="Remove availability">-</button>`;
  return row;
}

function resetListingForm() {
  $("#listing-form").reset();
  delete $("#listing-form").dataset.editingId;
  $("#form-title-eyebrow").textContent = "Add a service";
  $("#form-title-h1").textContent = "Create Listing";
  const list = $("#availability-list");
  list.innerHTML = "";
  list.appendChild(makeAvailabilityRow(""));
  $("#form-errors").hidden = true;
  $("#success-message").hidden = true;
}

$("#add-slot").addEventListener("click", () => {
  $("#availability-list").appendChild(makeAvailabilityRow(""));
});

$("#availability-list").addEventListener("click", (event) => {
  if (event.target.classList.contains("remove-slot") && $$(".availability-row").length > 1) {
    event.target.closest(".availability-row").remove();
  }
});

function getSlots() {
  return $$(".availability-row")
    .map((row) => {
      const date = row.querySelector(".avail-date").value;
      const time = row.querySelector(".avail-time").value;
      return date && time ? `${date}T${time}:00Z` : "";
    })
    .filter(Boolean);
}

function validateListing(data) {
  const errors = [];
  if (!SERVICE_CATEGORIES.includes(data.service_type)) errors.push("Choose cleaning, handyman, moving, or custom.");
  if (!data.title.trim()) errors.push("Title is required.");
  if (!Number.isFinite(data.hourly_rate) || data.hourly_rate <= 0) errors.push("Hourly rate must be a positive number.");
  if (!data.availability_slots.length) errors.push("Add at least one availability date and time.");
  return errors;
}

$("#listing-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = {
    service_type: $("#service_type").value,
    title: $("#title").value,
    description: $("#description").value,
    hourly_rate: Number($("#hourly_rate").value),
    availability_slots: getSlots(),
  };
  const errors = validateListing(data);
  const errorBox = $("#form-errors");
  errorBox.querySelector("ul").innerHTML = errors.map((e) => `<li>${esc(e)}</li>`).join("");
  errorBox.hidden = !errors.length;
  $("#success-message").hidden = true;
  if (errors.length) return;

  const editingId = $("#listing-form").dataset.editingId;
  const payload = {
    provider_id: state.provider.provider_id,
    title: data.title.trim(),
    service_type: data.service_type,
    description: data.description.trim(),
    hourly_rate: Number(data.hourly_rate.toFixed(2)),
    availability_slots: data.availability_slots,
  };

  let error;
  if (editingId) {
    ({ error } = await supabase.from("Listings").update(payload).eq("listing_id", editingId));
  } else {
    payload.listing_id = `lst_${randomDigits(6)}`;
    ({ error } = await supabase.from("Listings").insert(payload));
  }

  if (error) {
    errorBox.hidden = false;
    errorBox.querySelector("ul").innerHTML = `<li>${esc(error.message)}</li>`;
    return;
  }

  await loadListings();
  renderListings();
  $("#success-message").hidden = false;
  resetListingForm();
  $("#success-message").hidden = false;
  showView("listings");
});

/** ================= BOOKINGS / REQUESTS ================= */

async function loadBookings() {
  if (!state.listings.length) {
    state.bookings = [];
    return;
  }
  const listingIds = state.listings.map((l) => l.listing_id);
  const { data, error } = await supabase
    .from("Bookings")
    .select("*")
    .in("listing_id", listingIds)
    .order("booking_id", { ascending: false });
  if (error) {
    console.error(error);
    return;
  }
  const listingById = Object.fromEntries(state.listings.map((l) => [l.listing_id, l]));
  state.bookings = (data || []).map((b) => ({ ...b, listing: listingById[b.listing_id] }));
}

function renderBookings() {
  const pending = state.bookings.filter((b) => b.booking_status === "pending");
  $("#pending-count").textContent = pending.length || "";

  const list = $("#booking-list");
  if (!state.bookings.length) {
    list.innerHTML = '<div class="empty">No booking requests yet.</div>';
    return;
  }
  list.innerHTML = state.bookings
    .map((b) => {
      let actions = "";
      if (b.booking_status === "pending") {
        actions = `
          <div class="booking-actions">
            <button class="primary" data-action="accept" data-id="${esc(b.booking_id)}">Accept</button>
            <button class="secondary decline" data-action="decline" data-id="${esc(b.booking_id)}">Decline</button>
          </div>`;
      } else if (b.booking_status === "confirmed") {
        actions = `
          <div class="booking-actions">
            <button class="primary" data-action="complete" data-id="${esc(b.booking_id)}">Mark complete</button>
          </div>`;
      }
      return `
        <article class="booking">
          <div>
            <span class="tag">${esc(b.booking_status)}</span>
            <h2>${esc(b.listing?.title || b.listing_id)}</h2>
            <p>${esc(b.customer_id)} &middot; $${Number(b.total_cost ?? 0).toFixed(2)}</p>
          </div>
          ${actions}
        </article>`;
    })
    .join("");
}

$("#booking-list").addEventListener("click", async (event) => {
  const btn = event.target.closest("button[data-action]");
  if (!btn) return;
  const id = btn.dataset.id;
  const action = btn.dataset.action;
  let newStatus = null;
  if (action === "accept") newStatus = "confirmed";
  else if (action === "decline") newStatus = "declined";
  else if (action === "complete") newStatus = "completed";
  if (!newStatus) return;

  const { error } = await supabase.from("Bookings").update({ booking_status: newStatus }).eq("booking_id", id);
  if (error) {
    alert("Could not update booking: " + error.message);
    return;
  }
  await loadBookings();
  renderBookings();
  await loadReviewsAndEarnings();
  renderReviewsAndEarnings();
});

/** ================= REVIEWS / EARNINGS ================= */

async function loadReviewsAndEarnings() {
  const listingIds = state.listings.map((l) => l.listing_id);
  const bookingIds = state.bookings.map((b) => b.booking_id);
  const orFilters = [];
  if (listingIds.length) orFilters.push(`and(reference_type.eq.listing_id,reference_id.in.(${listingIds.join(",")}))`);
  if (bookingIds.length) orFilters.push(`and(reference_type.eq.booking_id,reference_id.in.(${bookingIds.join(",")}))`);

  if (orFilters.length) {
    const { data, error } = await supabase
      .from("trust_safety")
      .select("*")
      .or(orFilters.join(","));
    if (error) {
      console.error(error);
      state.reviews = [];
    } else {
      state.reviews = (data || []).filter((r) => r.rating);
    }
  } else {
    state.reviews = [];
  }
}

function renderReviewsAndEarnings() {
  const completed = state.bookings.filter((b) => b.booking_status === "completed");
  const totalEarnings = completed.reduce((sum, b) => sum + Number(b.total_cost ?? 0), 0);
  const ratings = state.reviews.map((r) => Number(r.rating)).filter((n) => Number.isFinite(n));
  const avgRating = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : "—";

  $("#earnings-total").textContent = `$${totalEarnings.toFixed(2)}`;
  $("#earnings-jobs").textContent = completed.length;
  $("#earnings-rating").textContent = avgRating;

  const list = $("#review-list");
  if (!state.reviews.length) {
    list.innerHTML = '<div class="empty">No reviews yet.</div>';
    return;
  }
  list.innerHTML = state.reviews
    .map(
      (r) => `
      <article class="booking">
        <div>
          <span class="tag">${"★".repeat(Number(r.rating) || 0)}${"☆".repeat(5 - (Number(r.rating) || 0))}</span>
          <h2>${esc(r.reference_id)}</h2>
          <p>Status: ${esc(r.flag_status)}${r.flag_type ? " &middot; " + esc(r.flag_type) : ""}</p>
        </div>
      </article>`
    )
    .join("");
}

/** ================= NAV / VIEW SWITCH ================= */

function showView(name) {
  $$(".view").forEach((view) => view.classList.toggle("visible", view.id === name + "-view"));
  $$("nav button[data-view]").forEach((button) => button.classList.toggle("active", button.dataset.view === name));
  if (name === "create") resetListingFormIfNew();
}

function resetListingFormIfNew() {
  if (!$("#listing-form").dataset.editingId) resetListingForm();
}

$$("nav button[data-view]").forEach((button) =>
  button.addEventListener("click", () => showView(button.dataset.view))
);

/** ================= REFRESH ================= */

async function refreshAll() {
  await loadListings();
  renderListings();
  await loadBookings();
  renderBookings();
  await loadReviewsAndEarnings();
  renderReviewsAndEarnings();
}

/** ================= BOOT ================= */

resetListingForm();
setAuthMode("signin");

supabase.auth.getSession().then(async ({ data }) => {
  if (data.session) {
    await onSignedIn(data.session);
  }
});

supabase.auth.onAuthStateChange((_event, session) => {
  if (!session) {
    state.session = null;
    state.provider = null;
  }
});
