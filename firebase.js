// ─── YOUR FIREBASE CONFIG ─────────────────────────────────────────────────────
// This is already set up with your database URL. No changes needed here.

const FIREBASE_URL = "https://filament-tracker-18724-default-rtdb.firebaseio.com";
const DB_KEY = "filamentTracker";

export async function firebaseGet() {
  try {
    const res = await fetch(`${FIREBASE_URL}/${DB_KEY}.json`);
    if (!res.ok) return null;
    const data = await res.json();
    return data;
  } catch {
    return null;
  }
}

export async function firebaseSet(data) {
  try {
    const res = await fetch(`${FIREBASE_URL}/${DB_KEY}.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    return res.ok;
  } catch {
    return false;
  }
}
