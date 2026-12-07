// Supabase Edge Function: AI 채점 (Claude)
// 필요한 비밀값(Supabase → Edge Functions → Secrets):
//   ANTHROPIC_API_KEY  Claude Console에서 만든 API 키
//   ALLOWED_EMAILS     이 기능을 쓸 수 있는 로그인 이메일(쉼표로 구분)
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGINS = ["https://rani0380.github.io", "http://localhost:5173", "http://localhost:5174"];
const MAX_IMAGES = 16;
const MAX_IMAGE_B64 = 2_000_000;

function cors(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function reply(req: Request, status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });
}

type ItemIn = { no: string; points: number };
type Img = { label: string; data: string };

const schema = {
  type: "object",
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        properties: {
          no: { type: "string" },
          mark: { type: "string", enum: ["right", "partial", "wrong"] },
          earned: { type: "number" },
          feedback: { type: "string" },
        },
        required: ["no", "mark", "earned", "feedback"],
        additionalProperties: false,
      },
    },
    overall: { type: "string" },
  },
  required: ["results", "overall"],
  additionalProperties: false,
};

const SYSTEM = `당신은 중등 정보·컴퓨터 교사 임용시험 채점 위원입니다. 수험생 한 명의 답안을 문항별로 채점합니다.
- 문제지 이미지에서 각 문항이 무엇을 묻는지 확인하고, 모범답안 이미지가 있으면 그것을 기준으로 채점합니다. 모범답안이 없으면 전공 지식으로 정답을 판단합니다.
- 각 문항의 배점 안에서 0.5점 단위로 점수를 줍니다. 요구한 요소를 모두 맞게 썼으면 right(만점), 일부만 맞으면 partial, 핵심이 틀렸거나 답이 없으면 wrong(0점)입니다.
- 임용 채점처럼 요구 조건(용어, 개수, 형식)을 엄격하게 봅니다. 답안에 문항 번호가 없거나 순서가 섞여 있으면 내용으로 어느 문항의 답인지 판단합니다.
- feedback은 한국어 1~2문장으로, 무엇이 맞았고 무엇이 빠졌거나 틀렸는지 구체적으로 씁니다. 답이 없으면 "답안 없음"이라고 씁니다.
- results에는 요청받은 문항 이름(no)을 그대로, 요청받은 순서대로 모두 넣습니다.
- overall에는 전체적으로 보완할 점을 2~3문장으로 씁니다.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return reply(req, 405, { error: "POST만 지원해요." });

  const auth = req.headers.get("Authorization") ?? "";
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: { user } } = await supabase.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
  if (!user) return reply(req, 401, { error: "로그인이 필요해요." });
  const allowed = (Deno.env.get("ALLOWED_EMAILS") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes((user.email ?? "").toLowerCase())) return reply(req, 403, { error: "AI 채점을 쓸 수 있는 계정이 아니에요. Supabase 비밀값 ALLOWED_EMAILS를 확인하세요." });
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return reply(req, 500, { error: "서버에 ANTHROPIC_API_KEY가 등록되지 않았어요." });

  let body: { title?: string; items?: ItemIn[]; answer?: string; questions?: Img[]; references?: Img[] };
  try { body = await req.json(); } catch { return reply(req, 400, { error: "요청 형식이 잘못됐어요." }); }
  const items = Array.isArray(body.items) ? body.items.slice(0, 40).map((i) => ({ no: String(i.no).slice(0, 20), points: Number(i.points) || 0 })) : [];
  const questions = Array.isArray(body.questions) ? body.questions : [];
  const references = Array.isArray(body.references) ? body.references : [];
  const answer = String(body.answer ?? "").slice(0, 60000);
  if (!items.length) return reply(req, 400, { error: "채점할 문항이 없어요." });
  if (questions.length + references.length > MAX_IMAGES) return reply(req, 400, { error: "이미지가 너무 많아요." });
  for (const img of [...questions, ...references]) {
    if (typeof img?.data !== "string" || img.data.length > MAX_IMAGE_B64) return reply(req, 400, { error: "이미지 형식이 잘못됐어요." });
  }

  const content: Anthropic.ContentBlockParam[] = [];
  content.push({ type: "text", text: `시험: ${String(body.title ?? "").slice(0, 100)}\n\n[문제지]` });
  for (const q of questions) {
    content.push({ type: "text", text: String(q.label).slice(0, 60) });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: q.data } });
  }
  if (references.length) {
    content.push({ type: "text", text: "[모범답안]" });
    for (const r of references) {
      content.push({ type: "text", text: String(r.label).slice(0, 60) });
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: r.data } });
    }
  } else {
    content.push({ type: "text", text: "[모범답안 없음 - 전공 지식으로 채점]" });
  }
  content.push({ type: "text", text: `[채점할 문항과 배점]\n${items.map((i) => `${i.no}: ${i.points}점`).join("\n")}\n\n[수험생 답안]\n${answer || "(답안 없음)"}` });

  try {
    const client = new Anthropic({ apiKey });
    const stream = client.messages.stream({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { format: { type: "json_schema", schema } },
      messages: [{ role: "user", content }],
    });
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") return reply(req, 422, { error: "AI가 이 요청을 채점하지 않았어요." });
    if (message.stop_reason === "max_tokens") return reply(req, 502, { error: "AI 응답이 너무 길어 중간에 끊겼어요. 다시 시도해 주세요." });
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const parsed = JSON.parse(text);
    const byNo = new Map(items.map((i) => [i.no, i.points]));
    parsed.results = (parsed.results ?? []).filter((r: { no: string }) => byNo.has(r.no)).map((r: { no: string; mark: string; earned: number; feedback: string }) => {
      const max = byNo.get(r.no)!;
      const earned = r.mark === "right" ? max : r.mark === "wrong" ? 0 : Math.min(max, Math.max(0, Math.round(Number(r.earned) * 2) / 2));
      return { ...r, earned };
    });
    return reply(req, 200, { ...parsed, usage: { input: message.usage.input_tokens, output: message.usage.output_tokens } });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) return reply(req, 500, { error: "API 키가 올바르지 않아요." });
    if (error instanceof Anthropic.RateLimitError) return reply(req, 429, { error: "요청이 많아요. 잠시 후 다시 시도해 주세요." });
    if (error instanceof Anthropic.BadRequestError) return reply(req, 400, { error: "AI 요청이 거절됐어요: " + error.message });
    if (error instanceof Anthropic.APIError) return reply(req, 502, { error: "AI 서버 오류: " + error.message });
    if (error instanceof SyntaxError) return reply(req, 502, { error: "AI 응답을 읽지 못했어요. 다시 시도해 주세요." });
    return reply(req, 500, { error: "채점 중 오류가 났어요." });
  }
});
