const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

app.use(express.static("public"));
app.get("/api/clue-search", async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 180);
  if (!q) return res.json({ query: "", results: [] });

  try {
    // Wikipedia's public search API: no API key required.
    const url = "https://de.wikipedia.org/w/api.php?action=query&list=search&srsearch="
      + encodeURIComponent(q + " Auto Automobil") + "&format=json&origin=*&srlimit=6";
    const response = await fetch(url, { headers: { "User-Agent": "CarGuess/2.0 (clue research demo)" } });
    if (!response.ok) throw new Error("Search service unavailable");
    const data = await response.json();
    const results = (data.query?.search || []).map(item => ({
      title: item.title,
      snippet: item.snippet.replace(/<[^>]*>/g, ""),
      url: "https://de.wikipedia.org/wiki/" + encodeURIComponent(item.title.replace(/ /g, "_"))
    }));
    res.json({ query: q, results });
  } catch (e) {
    res.status(502).json({ error: "Die Hinweissuche ist gerade nicht erreichbar." });
  }
});

// Explainable clue assistant + Wikipedia research. This demo is not a generative AI API.
app.get("/api/assistant", async (req, res) => {
  const notes = String(req.query.notes || "").trim().slice(0, 1200);
  if (!notes) return res.json({ summary: "Schreib ein paar Hinweise in deine Notizen.", candidates: [], sources: [] });
  const t = notes.toLowerCase();
  const match = t.match(/\b(19[0-9]{2}|20[0-2][0-9])\b/);
  const year = match ? Number(match[1]) : null;
  const candidates = [];
  const add = (name, reason, confidence) => { if (!candidates.some(c => c.name === name)) candidates.push({ name, reason, confidence }); };
  if (/\b(vw|volkswagen)\b/.test(t)) {
    if (!year || (year >= 1974 && year <= 1983)) add("Volkswagen Golf I", "Der Golf I kam 1974 auf den Markt.", "hoch");
    if (!year || (year >= 1973 && year <= 1981)) add("Volkswagen Passat B1", "Die erste Passat-Generation wurde ab 1973 angeboten.", "mittel");
    if (!year || (year >= 1974 && year <= 1981)) add("Volkswagen Scirocco I", "Der Scirocco I startete 1974.", "mittel");
  }
  if (/\bbmw\b/.test(t) && (!year || (year >= 1975 && year <= 1983))) add("BMW 3er E21", "Die erste 3er-Generation erschien 1975.", "mittel");
  if (/\b(mercedes|benz)\b/.test(t) && (!year || (year >= 1976 && year <= 1985))) add("Mercedes-Benz W123", "Die Baureihe W123 wurde ab 1976 verkauft.", "mittel");
  if (/\bford\b/.test(t) && year && year >= 1964 && year <= 1973) add("Ford Mustang (1. Generation)", "Die erste Mustang-Generation passt zeitlich.", "mittel");
  if (/\b(grün|green|british racing green)\b/.test(t)) add("Mehrere mögliche Modelle", "Eine grüne Lackierung ist allein nicht eindeutig.", "niedrig");
  let sources = [];
  try {
    const url = "https://de.wikipedia.org/w/api.php?action=query&list=search&srsearch=" + encodeURIComponent(notes + " Automodell") + "&format=json&origin=*&srlimit=5";
    const response = await fetch(url, { headers: { "User-Agent": "CarGuess/2.1 clue assistant" } });
    if (response.ok) {
      const data = await response.json();
      sources = (data.query?.search || []).map(item => ({ title: item.title, snippet: item.snippet.replace(/<[^>]*>/g, ""), url: "https://de.wikipedia.org/wiki/" + encodeURIComponent(item.title.replace(/ /g, "_")) }));
    }
  } catch (_) {}
  res.json({ summary: candidates.length ? "Ich habe passende Kandidaten aus Marke und Zeitraum abgeleitet. Vergleiche sie mit weiteren Hinweisen." : "Noch kein eindeutiger Treffer. Ergänze Marke, Baujahr oder Karosserieform.", candidates: candidates.slice(0, 5), sources });
});

const rooms = new Map();
const clean = value => String(value || "").trim().slice(0, 24);
const roomCode = () => Math.random().toString(36).slice(2, 6).toUpperCase();

function publicState(room) {
  return {
    code: room.code,
    players: room.players.map(p => ({ name: p.name, connected: p.connected })),
    hostId: room.hostId,
    phase: room.phase,
    round: room.round,
    totalRounds: room.totalRounds,
    scores: room.scores,
    activeSetter: room.activeSetter,
    clue: room.clue,
    lastResult: room.lastResult
  };
}
function emitRoom(room) { io.to(room.code).emit("room-state", publicState(room)); }

io.on("connection", socket => {
  socket.on("create-room", ({ name }, cb = () => {}) => {
    let code;
    do { code = roomCode(); } while (rooms.has(code));
    const room = {
      code, hostId: socket.id,
      players: [{ id: socket.id, name: clean(name) || "Spieler 1", connected: true }],
      phase: "lobby", round: 1, totalRounds: 5, scores: [0, 0],
      activeSetter: 0, secretAnswer: "", clue: "", lastResult: null
    };
    rooms.set(code, room); socket.join(code);
    cb({ ok: true, code }); emitRoom(room);
  });

  socket.on("join-room", ({ code, name }, cb = () => {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) return cb({ ok: false, error: "Raum nicht gefunden." });
    if (room.players.length >= 2) return cb({ ok: false, error: "Der Raum ist bereits voll." });
    if (room.phase !== "lobby") return cb({ ok: false, error: "Diese Runde läuft bereits." });
    room.players.push({ id: socket.id, name: clean(name) || "Spieler 2", connected: true });
    socket.join(room.code); cb({ ok: true }); emitRoom(room);
  });

  socket.on("start-game", ({ code }, cb = () => {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.hostId !== socket.id) return cb({ ok: false, error: "Nur der Host kann starten." });
    if (room.players.length !== 2) return cb({ ok: false, error: "Warte noch auf Spieler 2." });
    room.phase = "setting"; room.round = 1; room.scores = [0, 0];
    room.activeSetter = 0; room.secretAnswer = ""; room.clue = ""; room.lastResult = null;
    cb({ ok: true }); emitRoom(room);
  });

  socket.on("set-car", ({ code, answer }, cb = () => {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.phase !== "setting") return cb({ ok: false, error: "Diese Runde ist nicht bereit." });
    const index = room.players.findIndex(p => p.id === socket.id);
    if (index !== room.activeSetter) return cb({ ok: false, error: "Du bist gerade nicht an der Reihe." });
    const value = String(answer || "").trim().slice(0, 60);
    if (!value) return cb({ ok: false, error: "Bitte gib ein Auto ein." });
    room.secretAnswer = value; room.phase = "guessing"; room.clue = "";
    cb({ ok: true }); emitRoom(room);
  });

  socket.on("submit-guess", ({ code, guess }, cb = () => {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.phase !== "guessing") return cb({ ok: false, error: "Gerade kann nicht geraten werden." });
    const index = room.players.findIndex(p => p.id === socket.id);
    if (index < 0 || index === room.activeSetter) return cb({ ok: false, error: "Du bist nicht der ratende Spieler." });
    const answerNorm = room.secretAnswer.toLocaleLowerCase("de").replace(/[^a-z0-9]/g, "");
    const guessNorm = String(guess || "").toLocaleLowerCase("de").replace(/[^a-z0-9]/g, "");
    if (!guessNorm) return cb({ ok: false, error: "Bitte gib einen Tipp ein." });
    const correct = guessNorm === answerNorm;
    if (correct) room.scores[index]++;
    room.lastResult = { correct, answer: room.secretAnswer, guess: String(guess).slice(0, 60), scorer: index };
    room.phase = "result";
    cb({ ok: true }); emitRoom(room);
  });

  socket.on("next-round", ({ code }, cb = () => {}) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.phase !== "result") return cb({ ok: false, error: "Die Runde ist noch nicht beendet." });
    if (room.round >= room.totalRounds) { room.phase = "finished"; cb({ ok: true }); emitRoom(room); return; }
    room.round++; room.activeSetter = 1 - room.activeSetter;
    room.secretAnswer = ""; room.clue = ""; room.lastResult = null; room.phase = "setting";
    cb({ ok: true }); emitRoom(room);
  });

  socket.on("disconnect", () => {
    for (const [code, room] of rooms) {
      const player = room.players.find(p => p.id === socket.id);
      if (player) {
        player.connected = false;
        emitRoom(room);
        // Keep room briefly so a dropped player can see that their opponent disconnected.
        setTimeout(() => {
          const current = rooms.get(code);
          if (current && current.players.some(p => !p.connected)) rooms.delete(code);
        }, 120000);
      }
    }
  });
});

server.listen(PORT, () => console.log(`CarGuess 2.0 läuft auf http://localhost:${PORT}`));
