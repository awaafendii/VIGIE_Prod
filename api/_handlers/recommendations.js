/* /api/recommendations — recommandations historisées (Phase 2)
   ------------------------------------------------------------
   GET  ?orgId= : recommandations où l'org est la PME OU l'institution
                  (RLS : seules les parties concernées voient la ligne).
   POST { pmeOrgId, institutionOrgId, assessmentId?, title, body, actions, level }
        : l'auteur doit être membre de l'INSTITUTION avec un rôle habilité.
          Crée la recommandation + un évènement 'sent' (historisé).
   POST { recommendationId, event, payload? }
        : évènement de la PME destinataire (event ∈ read | reply | action_done).
          Met à jour le statut / l'état des actions + historise l'évènement.
   ============================================================ */
import { json } from "../_lib/securite.js";
import { configured } from "../_lib/db.js";
import { utilisateur, membre, journaliser, clientUtilisateur } from "../_lib/auth.js";
import { client } from "../_lib/finance.js";

const ROLES_INST = ["admin", "credit_analyst", "credit_agent"];

async function corps(req) {
  if (req.body && typeof req.body === "object") return req.body;
  let b = ""; for await (const m of req) { b += m; if (b.length > 200000) break; }
  try { return b ? JSON.parse(b) : {}; } catch { return {}; }
}

export default async function handler(req, res) {
  if (!configured()) return json(res, 501, { erreur: "non_configure" });
  const u = await utilisateur(req);
  if (!u) return json(res, 401, { erreur: "auth" });

  if (req.method === "GET") {
    const orgId = new URL(req.url, "http://x").searchParams.get("orgId");
    if (!orgId) return json(res, 400, { erreur: "orgId" });
    if (!(await membre(u.id, orgId))) return json(res, 403, { erreur: "acces" });
    const cli = clientUtilisateur(u);
    const { data, error } = await cli.from("recommendations")
      .select("id, pme_org_id, institution_org_id, title, body, actions, level, status, sent_at")
      .or(`pme_org_id.eq.${orgId},institution_org_id.eq.${orgId}`)
      .order("sent_at", { ascending: false });
    if (error) return json(res, 500, { erreur: "lecture", message: error.message });
    // Enrichissement : noms des organisations parties (via clé service, lecture
    // de noms seulement — l'utilisateur est déjà partie à ces lignes par la RLS).
    const ids = [...new Set((data || []).flatMap((r) => [r.pme_org_id, r.institution_org_id]).filter(Boolean))];
    let noms = {};
    if (ids.length) {
      const { data: orgs } = await client().from("organizations").select("id, name").in("id", ids);
      noms = Object.fromEntries((orgs || []).map((o) => [o.id, o.name]));
    }
    // Événements (lu / réponse / action cochée) — RLS : parties concernées.
    let evs = {};
    if (data && data.length) {
      const { data: events } = await cli.from("recommendation_events")
        .select("recommendation_id, event, payload, at")
        .in("recommendation_id", data.map((r) => r.id))
        .order("at", { ascending: true });
      (events || []).forEach((e) => { (evs[e.recommendation_id] = evs[e.recommendation_id] || []).push(e); });
    }
    const enrichi = (data || []).map((r) => ({ ...r, pme_name: noms[r.pme_org_id] || null, institution_name: noms[r.institution_org_id] || null, events: evs[r.id] || [] }));
    return json(res, 200, { recommendations: enrichi });
  }

  if (req.method === "POST") {
    const b = await corps(req);

    // --- Évènement PME sur une recommandation existante (lu / réponse / action) ---
    if (b.recommendationId) {
      const { recommendationId, event, payload } = b;
      const EVENTS = ["read", "reply", "action_done"];
      if (!EVENTS.includes(event)) return json(res, 400, { erreur: "event" });
      const cli = client();
      const { data: reco, error: eReco } = await cli.from("recommendations")
        .select("id, pme_org_id, institution_org_id, actions, status").eq("id", recommendationId).single();
      if (eReco || !reco) return json(res, 404, { erreur: "introuvable" });
      // Les évènements read/reply/action sont des actions de la PME destinataire.
      if (!(await membre(u.id, reco.pme_org_id))) return json(res, 403, { erreur: "acces" });
      if (event === "read") {
        if (reco.status === "sent") await cli.from("recommendations").update({ status: "read" }).eq("id", recommendationId);
      } else if (event === "reply") {
        await cli.from("recommendations").update({ status: "replied" }).eq("id", recommendationId);
      } else if (event === "action_done") {
        const arr = Array.isArray(reco.actions) ? reco.actions.map((a) => (typeof a === "string" ? { texte: a, fait: false } : { texte: a.texte || a.text || "", fait: !!a.fait })) : [];
        if (payload && Number.isInteger(payload.index) && arr[payload.index]) {
          arr[payload.index].fait = !!payload.fait;
          await cli.from("recommendations").update({ actions: arr }).eq("id", recommendationId);
        }
      }
      await cli.from("recommendation_events").insert({ recommendation_id: recommendationId, actor_user: u.id, event, payload: payload || null });
      await journaliser(req, { actorUser: u.id, actorOrg: reco.pme_org_id, action: `recommendation.${event}`, targetOrg: reco.institution_org_id, targetType: "recommendation", targetId: recommendationId });
      return json(res, 200, { ok: true });
    }

    const { pmeOrgId, institutionOrgId, assessmentId, title, body, actions, level } = b;
    if (!pmeOrgId || !institutionOrgId || !title) return json(res, 400, { erreur: "payload" });
    const m = await membre(u.id, institutionOrgId, ROLES_INST);
    if (!m) return json(res, 403, { erreur: "role", message: "Rôle institution requis pour émettre une recommandation." });

    const cli = client();
    const ins = await cli.from("recommendations").insert({
      pme_org_id: pmeOrgId, institution_org_id: institutionOrgId, assessment_id: assessmentId || null,
      author_user: u.id, title, body: body || null, actions: actions || null, level: level || null,
    }).select("id, sent_at").single();
    if (ins.error) return json(res, 500, { erreur: "ecriture", message: ins.error.message });
    await cli.from("recommendation_events").insert({ recommendation_id: ins.data.id, actor_user: u.id, event: "sent" });
    await journaliser(req, { actorUser: u.id, actorOrg: institutionOrgId, action: "recommendation.send", targetOrg: pmeOrgId, targetType: "recommendation", targetId: ins.data.id });
    return json(res, 200, { id: ins.data.id, sent_at: ins.data.sent_at });
  }

  return json(res, 405, { erreur: "methode" });
}
