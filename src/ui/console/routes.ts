import { randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { KaderActor, KaderAuth } from "../../modules/access/contract.js";
import type { ReportsService } from "../../modules/reports/contract.js";
import type { Ticket, TicketService } from "../../modules/tickets/contract.js";

export interface ConsoleDependencies {
  tickets: TicketService;
  reports: ReportsService;
  kaderAuth: KaderAuth;
}

const KEY_COOKIE = "sarasi_kader_key";
const CSRF_COOKIE = "sarasi_csrf";

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const actorFor = async (context: Context, auth: KaderAuth): Promise<KaderActor | null> => {
  const key = getCookie(context, KEY_COOKIE);

  return key ? auth.authenticate(key) : null;
};

const loginPage = (csrf: string, error?: string): string => `<!doctype html>
<html lang="id">
<head><meta charset="utf-8"><title>Sarasi Console</title></head>
<body>
<h1>Sarasi Console (demo)</h1>
${error ? `<p role="alert">${escapeHtml(error)}</p>` : ""}
<form method="post" action="/console/login">
  <input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
  <label>Kader API key <input type="password" name="apiKey" required autocomplete="off"></label>
  <button type="submit">Masuk</button>
</form>
</body>
</html>`;

const ticketRows = (tickets: Ticket[], csrf: string, actor: KaderActor): string =>
  tickets
    .map((ticket) => {
      const canAck = actor.role === "kader" && ticket.status === "new";
      const canResolve =
        ticket.status === "acked" &&
        (actor.role === "puskesmas" || ticket.assigneeSenderId === actor.senderId);
      const ackForm = canAck
        ? `<form method="post" action="/console/tickets/${escapeHtml(ticket.id)}/ack">
      <input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
      <button type="submit">ACK</button>
    </form>`
        : "";
      const resolveForm = canResolve
        ? `<form method="post" action="/console/tickets/${escapeHtml(ticket.id)}/resolve">
      <input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
      <button type="submit">Selesai</button>
    </form>`
        : "";

      return `<tr>
  <td>${escapeHtml(ticket.destinationDusun)}</td>
  <td>${escapeHtml(ticket.summary)}</td>
  <td>${escapeHtml(ticket.status)}</td>
  <td>${escapeHtml(ticket.createdAt)}</td>
  <td>${ackForm}${resolveForm}</td>
</tr>`;
    })
    .join("");

const dashboardPage = (
  actor: KaderActor,
  tickets: Ticket[],
  reportRows: { dusun: string; ageBand: string; sex: string; category: string; count: number }[],
  csrf: string,
): string => `<!doctype html>
<html lang="id">
<head><meta charset="utf-8"><title>Sarasi Console</title></head>
<body>
<header>
  <h1>Sarasi Console (demo)</h1>
  <p>Masuk sebagai ${escapeHtml(actor.role)}${actor.dusun ? ` — dusun ${escapeHtml(actor.dusun)}` : ""}.
  <a href="/console/logout">Keluar</a></p>
</header>
<section>
  <h2>Tiket</h2>
  ${
    tickets.length === 0
      ? "<p>Belum ada tiket pada lingkup akses Anda.</p>"
      : `<table><thead><tr><th>Dusun</th><th>Ringkasan</th><th>Status</th><th>Dibuat</th><th>Aksi</th></tr></thead><tbody>${ticketRows(tickets, csrf, actor)}</tbody></table>`
  }
</section>
<section>
  <h2>Rekap 30 hari (kelompok &lt;5 ditekan)</h2>
  ${
    reportRows.length === 0
      ? "<p>Belum ada kelompok agregat yang memenuhi ambang.</p>"
      : `<table><thead><tr><th>Dusun</th><th>Usia</th><th>Sex</th><th>Kategori</th><th>Jumlah</th></tr></thead><tbody>${reportRows
          .map(
            (row) =>
              `<tr><td>${escapeHtml(row.dusun)}</td><td>${escapeHtml(row.ageBand)}</td><td>${escapeHtml(row.sex)}</td><td>${escapeHtml(row.category)}</td><td>${row.count}</td></tr>`,
          )
          .join("")}</tbody></table>`
  }
  <p><a href="/console/rekap">Buka rekap</a></p>
</section>
</body>
</html>`;

const csrfFor = (context: Context): string => {
  const existing = getCookie(context, CSRF_COOKIE);

  if (existing) {
    return existing;
  }

  const token = randomUUID();

  setCookie(context, CSRF_COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: 60 * 60 * 8,
  });

  return token;
};

const verifyCsrf = (context: Context, submitted: string): boolean => {
  const expected = getCookie(context, CSRF_COOKIE);

  return expected !== undefined && expected === submitted;
};

export const createConsoleRoutes = (dependencies: ConsoleDependencies): Hono => {
  const router = new Hono();

  router.get("/", async (context) => {
    const actor = await actorFor(context, dependencies.kaderAuth);

    if (!actor) {
      return context.html(loginPage(csrfFor(context)));
    }

    const [tickets, report] = await Promise.all([
      dependencies.tickets.listForActor(actor),
      dependencies.reports.aggregate(actor, { period: "30d" }),
    ]);

    return context.html(
      dashboardPage(actor, tickets, report.status === "ok" ? report.rows : [], csrfFor(context)),
    );
  });

  router.post("/login", async (context) => {
    const body = await context.req.parseBody();
    const apiKey = typeof body.apiKey === "string" ? body.apiKey : "";
    const csrf = typeof body.csrf === "string" ? body.csrf : "";

    if (!verifyCsrf(context, csrf)) {
      return context.json({ error: "invalid_csrf" }, 403);
    }

    const actor = await dependencies.kaderAuth.authenticate(apiKey);

    if (!actor) {
      return context.html(loginPage(csrfFor(context), "Kunci kader tidak valid."), 401);
    }

    setCookie(context, KEY_COOKIE, apiKey, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      maxAge: 60 * 60 * 8,
    });
    setCookie(context, CSRF_COOKIE, randomUUID(), {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      maxAge: 60 * 60 * 8,
    });

    return context.redirect("/console", 303);
  });

  router.get("/logout", (context) => {
    deleteCookie(context, KEY_COOKIE, { path: "/" });
    deleteCookie(context, CSRF_COOKIE, { path: "/" });

    return context.redirect("/console", 303);
  });

  router.get("/rekap", async (context) => {
    const actor = await actorFor(context, dependencies.kaderAuth);

    if (!actor) {
      return context.html(loginPage(csrfFor(context)));
    }

    const report = await dependencies.reports.aggregate(actor, { period: "30d" });
    const tickets = await dependencies.tickets.listForActor(actor);

    return context.html(
      dashboardPage(actor, tickets, report.status === "ok" ? report.rows : [], csrfFor(context)),
    );
  });

  for (const [action, method] of [
    ["ack", "acknowledge"],
    ["resolve", "resolve"],
  ] as const) {
    router.post(`/tickets/:id/${action}`, async (context) => {
      const actor = await actorFor(context, dependencies.kaderAuth);

      if (!actor) {
        return context.redirect("/console", 303);
      }

      const body = await context.req.parseBody();
      const csrf = typeof body.csrf === "string" ? body.csrf : "";

      if (!verifyCsrf(context, csrf)) {
        return context.json({ error: "invalid_csrf" }, 403);
      }

      const result =
        method === "acknowledge"
          ? await dependencies.tickets.acknowledge({
              ticketId: context.req.param("id"),
              actor,
            })
          : await dependencies.tickets.resolve({
              ticketId: context.req.param("id"),
              actor,
            });
      const success =
        result === "acknowledged" ||
        result === "already-acknowledged" ||
        result === "resolved" ||
        result === "already-resolved";

      if (success) {
        return context.redirect("/console", 303);
      }

      let status: 403 | 404 | 409 = 404;

      if (result === "forbidden") {
        status = 403;
      } else if (result === "conflict") {
        status = 409;
      }

      return context.html(
        `<p>Aksi tidak dapat dilakukan: ${escapeHtml(result)}.</p><p><a href="/console">Kembali</a></p>`,
        status,
      );
    });
  }

  return router;
};
