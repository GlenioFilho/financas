// Supabase Edge Function "lembretes": avisos no celular das contas a vencer.
// Publicada com "Verify JWT" DESLIGADO: não precisa de login nem de segredo, porque
// não devolve dado nenhum e cada aviso sai uma vez só (push_log).
//
//   GET                       → { publicKey }  chave pública para o celular se inscrever
//   POST {}                   → lembretes de hoje (pg_cron, 005_push_reminders.sql):
//                               3 dias antes, véspera, no dia e, se atrasar, uma vez por dia
//   POST { test: endpoint }   → um aviso de teste só para esse celular, se ele estiver inscrito
//
// As chaves VAPID nascem aqui na primeira vez e ficam em push_config, que só o servidor lê:
// nenhum segredo precisa ser copiado para lugar nenhum.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const TZ = "Europe/Dublin";
const APP_URL = "https://gleniofilho.github.io/financas/";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Keys = { public_key: string; private_key: string };
async function vapid(): Promise<Keys> {
  const read = () => db.from("push_config").select("public_key, private_key").eq("id", 1).maybeSingle();
  let { data } = await read();
  if (!data) {
    const k = webpush.generateVAPIDKeys();
    await db.from("push_config").upsert({ id: 1, public_key: k.publicKey, private_key: k.privateKey }, { onConflict: "id", ignoreDuplicates: true });
    ({ data } = await read());
  }
  webpush.setVapidDetails(APP_URL, data!.public_key, data!.private_key);
  return data!;
}

type Sub = { endpoint: string; p256dh: string; auth: string };
async function send(subs: Sub[], payload: object) {
  await vapid();
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 60 * 60 * 12 });
      sent++;
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      else console.error("push falhou", code, (err as Error).message);
    }
  }));
  return sent;
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const hourNow = () => +new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(new Date());
const addDays = (d: string, k: number) => new Date(Date.parse(d + "T12:00:00Z") + k * 864e5).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
const euro = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "EUR" }).format(v);
const dia = (d: string) => new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(d + "T12:00:00Z"));

async function reminders() {
  if (hourNow() < 9) return { skipped: "antes das 9h" };
  const t = today();
  const { data: bills, error } = await db.from("bills")
    .select("id, household_id, name, emoji, amount, due_on, due_amount")
    .eq("active", true).not("due_on", "is", null).lte("due_on", addDays(t, 3));
  if (error) throw error;
  let sent = 0;
  for (const b of bills ?? []) {
    const n = daysBetween(t, b.due_on);
    const step = n < 0 ? `atrasada:${t}` : n === 0 ? "hoje" : n === 1 ? "amanha" : "3dias";
    const { error: dup } = await db.from("push_log").insert({ key: `conta:${b.id}:${b.due_on}:${step}` });
    if (dup) continue; // já avisado
    const when = n < 0 ? `venceu há ${-n} dia${n === -1 ? "" : "s"}` : n === 0 ? "vence hoje" : n === 1 ? "vence amanhã" : `vence em ${n} dias`;
    const { data: subs } = await db.from("push_subscriptions").select("endpoint, p256dh, auth").eq("household_id", b.household_id);
    sent += await send(subs ?? [], {
      title: `${b.emoji || "🧾"} ${b.name} ${when}`,
      body: `${euro(Number(b.due_amount ?? b.amount))} · ${dia(b.due_on)}. Quando pagar, toque em ✓ Paguei.`,
      tag: `conta-${b.id}`,
    });
  }
  return { sent, bills: bills?.length ?? 0 };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    if (req.method === "GET") return json({ publicKey: (await vapid()).public_key });
    const body = await req.json().catch(() => ({}));
    if (typeof body.test === "string") {
      const { data: subs } = await db.from("push_subscriptions").select("endpoint, p256dh, auth").eq("endpoint", body.test);
      const sent = await send(subs ?? [], { title: "🔔 Avisos ligados", body: "Você vai receber um aviso 3 dias antes, na véspera e no dia de cada conta.", tag: "teste" });
      return json({ sent });
    }
    return json(await reminders());
  } catch (err) {
    console.error(err);
    return json({ error: (err as Error).message }, 500);
  }
});
