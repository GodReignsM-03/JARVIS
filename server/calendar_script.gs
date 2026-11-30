// Jarvis <-> Google Calendar + Gmail bridge. Runs inside YOUR Google account (script.google.com).
// Only requests carrying this secret are answered; everything else is refused.
const SECRET = "__JARVIS_SECRET__";

function doPost(e) {
  let req = {};
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: "bad request" }); }
  if (req.secret !== SECRET) return out({ ok: false, error: "unauthorized" });
  try {
    if (req.action === "ping") return out({ ok: true, features: ["calendar", "gmail"], script_version: 2,
      calendars: CalendarApp.getAllOwnedCalendars().map(c => c.getName()) });
    if (req.action === "mail_counts") return out(mailCounts());
    if (req.action === "mail_search") return out(mailSearch(req.query, req.max || 15));
    if (req.action === "mail_read") return out(mailRead(req.id));
    if (req.action === "mail_preview") return out(mailPreview(req.query));
    if (req.action === "mail_cleanup") return out(mailCleanup(req.query, req.op, req.max || 500));
    if (req.action === "mail_draft_reply") return out(mailDraftReply(req.id, req.body));
    if (req.action === "mail_send_draft") return out(mailSendDraft(req.draftId));
    if (req.action === "list") return out(listEvents(req.start, req.end));
    if (req.action === "create") return out(createEvent(req));
    if (req.action === "move") return out(moveEvent(req));
    if (req.action === "delete") return out(deleteEvent(req));
    return out({ ok: false, error: "unknown action" });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

function listEvents(start, end) {
  const s = new Date(start), e = new Date(end), events = [];
  CalendarApp.getAllCalendars().forEach(cal => {
    if (cal.isHidden()) return;
    cal.getEvents(s, e).forEach(ev => events.push({
      id: ev.getId(), calendar: cal.getName(), title: ev.getTitle(), allDay: ev.isAllDayEvent(),
      start: ev.getStartTime().toISOString(), end: ev.getEndTime().toISOString(), location: ev.getLocation() || ""
    }));
  });
  events.sort((a, b) => a.start < b.start ? -1 : 1);
  return { ok: true, events: events.slice(0, 50) };
}

function createEvent(r) {
  const ev = CalendarApp.getDefaultCalendar().createEvent(r.title, new Date(r.start), new Date(r.end),
    { location: r.location || "", description: "Added by Jarvis" });
  return { ok: true, id: ev.getId(), title: ev.getTitle(), start: ev.getStartTime().toISOString(), end: ev.getEndTime().toISOString() };
}

function findEvent(id) {
  const ev = CalendarApp.getEventById(id);
  if (!ev) throw new Error("event not found");
  return ev;
}

function moveEvent(r) {
  const ev = findEvent(r.id);
  ev.setTime(new Date(r.start), new Date(r.end));
  return { ok: true, id: ev.getId(), title: ev.getTitle(), start: ev.getStartTime().toISOString(), end: ev.getEndTime().toISOString() };
}

function deleteEvent(r) {
  const ev = findEvent(r.id), title = ev.getTitle();
  ev.deleteEvent();
  return { ok: true, id: r.id, title: title, deleted: true };
}

// ---------- Gmail ----------
function safeQuery(q) {
  // Starred mail is never touched by cleanups.
  return "(" + (q || "in:inbox") + ") -is:starred";
}

function mailCounts() {
  const n = (q) => GmailApp.search(q, 0, 500).length;
  return { ok: true, inbox_unread_primary: n("in:inbox is:unread category:primary"),
    inbox_total_primary: n("in:inbox category:primary"), promotions: n("in:inbox category:promotions"),
    social: n("in:inbox category:social"), updates: n("in:inbox category:updates"), note: "counts cap at 500" };
}

function summarize(t) {
  const m = t.getMessages(), last = m[m.length - 1];
  return { id: t.getId(), subject: t.getFirstMessageSubject(), from: last.getFrom(), date: last.getDate().toISOString(),
    unread: t.isUnread(), messages: m.length, snippet: last.getPlainBody().replace(/\s+/g, " ").slice(0, 160) };
}

function mailSearch(query, max) {
  const threads = GmailApp.search(query || "in:inbox", 0, Math.min(max, 30));
  return { ok: true, threads: threads.map(summarize) };
}

function mailRead(id) {
  const t = GmailApp.getThreadById(id);
  if (!t) throw new Error("email not found");
  return { ok: true, subject: t.getFirstMessageSubject(), messages: t.getMessages().slice(-5).map(m => ({
    from: m.getFrom(), to: m.getTo(), date: m.getDate().toISOString(), body: m.getPlainBody().slice(0, 3000) })) };
}

function mailPreview(query) {
  // Counting is quick; senders come from the newest 40 in one batch call (opening all 500 one by one took 25+ s).
  const threads = GmailApp.search(safeQuery(query), 0, 500), senders = {};
  GmailApp.getMessagesForThreads(threads.slice(0, 40)).forEach(m => {
    const f = m[0].getFrom().replace(/<.*>/, "").replace(/"/g, "").trim(); senders[f] = (senders[f] || 0) + 1; });
  const top = Object.keys(senders).sort((a, b) => senders[b] - senders[a]).slice(0, 6).map(k => k + " (" + senders[k] + ")");
  return { ok: true, query: safeQuery(query), count: threads.length, top_senders: top, senders_from_newest: Math.min(40, threads.length), capped_at_500: threads.length === 500 };
}

function mailCleanup(query, op, max) {
  if (["archive", "trash", "mark_read"].indexOf(op) < 0) throw new Error("unknown cleanup action");
  let done = 0;
  while (done < max) {
    const batch = GmailApp.search(safeQuery(query) + (op === "mark_read" ? " is:unread" : op === "archive" ? " in:inbox" : ""), 0, 100);
    if (!batch.length) break;
    if (op === "archive") GmailApp.moveThreadsToArchive(batch);
    if (op === "trash") GmailApp.moveThreadsToTrash(batch);
    if (op === "mark_read") GmailApp.markThreadsRead(batch);
    done += batch.length;
    if (batch.length < 100) break;
  }
  return { ok: true, op: op, count: done };
}

function mailDraftReply(id, body) {
  const t = GmailApp.getThreadById(id);
  if (!t) throw new Error("email not found");
  const d = t.createDraftReply(body);
  return { ok: true, draftId: d.getId(), to: t.getMessages()[t.getMessageCount() - 1].getFrom(), subject: t.getFirstMessageSubject() };
}

function mailSendDraft(draftId) {
  const d = GmailApp.getDraft(draftId);
  if (!d) throw new Error("draft not found");
  const m = d.send();
  return { ok: true, sent: true, subject: m.getSubject(), to: m.getTo() };
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
