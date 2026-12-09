/* Cloud Function: kirim push ke semua perangkat admin saat ada booking baru dari customer. */
const { onValueCreated } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
admin.initializeApp();

// Sama dengan isCust() di index.html
const isCust = (b) =>
  !!b && (b.source === "customer" || (b.mintaSparring !== undefined && b.noHp !== undefined));

const fmtTgl = (s) => {
  const [d, j] = String(s || "").split("T");
  const p = (d || "").split("-");
  if (p.length < 3) return s || "-";
  const tgl = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString("id-ID", {
    weekday: "short", day: "numeric", month: "short", timeZone: "UTC",
  });
  return tgl + (j ? " jam " + j.slice(0, 5) : "");
};

exports.notifBookingBaru = onValueCreated(
  {
    ref: "/booking/{id}",
    instance: "miniso1-default-rtdb",
    region: "us-central1", // samakan dengan lokasi Realtime Database
  },
  async (event) => {
    const b = event.data.val();
    if (!isCust(b)) return;

    // Booking multi-jam bisa tersimpan sebagai beberapa baris dengan bookingGroupId yang sama → kirim sekali saja.
    if (b.bookingGroupId) {
      const res = await admin
        .database()
        .ref("pushSent/" + String(b.bookingGroupId).replace(/[.#$\[\]/]/g, "_"))
        .transaction((cur) => (cur === null ? Date.now() : undefined));
      if (!res.committed) return;
    }

    const snap = await admin.database().ref("adminPushTokens").once("value");
    const tokens = Object.keys(snap.val() || {});
    if (!tokens.length) return;

    const body =
      fmtTgl(b.tgl) +
      " • " + (b.durasi || 1) + " jam" +
      (Number(b.dp) > 0 ? " • DP Rp" + Number(b.dp).toLocaleString("id-ID") : "") +
      (b.mintaSparring === "Ya" ? " • minta sparing" : "");

    const res = await admin.messaging().sendEachForTokens({
      tokens,
      data: { title: "🔔 Booking baru: " + (b.nama || "-"), body, url: "./" },
      webpush: { headers: { Urgency: "high", TTL: "86400" } },
      android: { priority: "high" },
    });

    // Buang token yang sudah tidak berlaku (aplikasi dihapus / izin dicabut)
    const dead = {};
    res.responses.forEach((r, i) => {
      const c = r.error && r.error.code;
      if (c === "messaging/registration-token-not-registered" || c === "messaging/invalid-registration-token") {
        dead["adminPushTokens/" + tokens[i]] = null;
      }
    });
    if (Object.keys(dead).length) await admin.database().ref().update(dead);
  }
);
