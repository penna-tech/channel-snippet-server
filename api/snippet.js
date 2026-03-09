// ============================================================
// Channel Talk Snippet Server
// POST /api/snippet
// ① Initialize: 매니저가 상담 열면 자동 실행 → 매크로 추천
// ② Submit: 매니저가 버튼 클릭 → 상세 답변 생성
// ============================================================

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const CHANNEL_API_KEY   = process.env.CHANNEL_ACCESS_KEY;
const CHANNEL_API_SECRET = process.env.CHANNEL_ACCESS_SECRET;
const WORKSPACE         = process.env.CHANNEL_WORKSPACE || 'pennaworld'; // desk URL용

// 채널톡 Open API 베이스 URL
const CT_API = 'https://api.channel.io/open/v5';

// ============================================================
// Vercel serverless handler
// ============================================================
export default async function handler(req, res) {
  // CORS 허용 (채널톡 서버에서 호출)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const body = req.body;
    const type = detectRequestType(body);

    if (type === 'initialize') {
      const result = await handleInitialize(body);
      return res.status(200).json(result);
    }

    if (type === 'submit') {
      const result = await handleSubmit(body);
      return res.status(200).json(result);
    }

    return res.status(400).json({ error: 'Unknown request type' });
  } catch (err) {
    console.error('Snippet server error:', err);
    return res.status(500).json({ error: err.message });
  }
}

// ============================================================
// Initialize: 상담 열릴 때 자동 실행
// ============================================================
async function handleInitialize(body) {
  const user    = body.user    || {};
  const manager = body.manager || {};
  const chat    = body.userChat || {};

  const userId   = user.id   || '';
  const chatId   = chat.id   || '';
  const userName = user.name || 'お客様';

  // 1. 현재 상담의 최근 메시지 가져오기 (고객 질문 파악용)
  const recentMessages = await getRecentMessages(chatId, 10);
  const customerText = recentMessages
    .filter(m => m.personType === 'user')
    .map(m => m.plainText)
    .filter(Boolean)
    .slice(-3)
    .join('\n');

  // 2. 과거 상담 이력 요약 (최근 3건)
  const pastChats = await getPastChats(userId, chatId, 3);
  const historySummary = pastChats.length > 0
    ? pastChats.map(c => `• ${c.summary} [${buildChatLink(WORKSPACE, c.id)}]`).join('\n')
    : null;

  // 3. 매크로 추천 (고객 텍스트 기반)
  const macroRecommendations = customerText
    ? await recommendMacros(customerText, chat)
    : [];

  // 4. Snippet UI 구성
  return buildSnippetResponse({
    userName,
    customerText,
    historySummary,
    macroRecommendations,
    chatId,
  });
}

// ============================================================
// Submit: 버튼 클릭 시 실행
// ============================================================
async function handleSubmit(body) {
  const componentId = body.componentId || '';
  const chat = body.userChat || {};
  const chatId = chat.id || '';

  // "더 많은 매크로 추천" 버튼
  if (componentId === 'btn-more-macros') {
    const recentMessages = await getRecentMessages(chatId, 20);
    const customerText = recentMessages
      .filter(m => m.personType === 'user')
      .map(m => m.plainText)
      .filter(Boolean)
      .join('\n');
    const macros = await recommendMacros(customerText, chat);
    return buildMacroListResponse(macros);
  }

  // "답변 초안 생성" 버튼
  if (componentId === 'btn-draft-answer') {
    const recentMessages = await getRecentMessages(chatId, 20);
    const customerText = recentMessages
      .filter(m => m.personType === 'user')
      .map(m => m.plainText)
      .filter(Boolean)
      .join('\n');
    const draft = await generateDraftAnswer(customerText);
    return buildDraftResponse(draft);
  }

  return buildSnippetResponse({ userName: 'お客様', macroRecommendations: [] });
}

// ============================================================
// Channel Talk API helpers
// ============================================================

// 채널톡 API 공통 헤더
function ctHeaders() {
  return {
    'Content-Type': 'application/json',
    'x-access-key': CHANNEL_API_KEY,
    'x-access-secret': CHANNEL_API_SECRET,
  };
}

// 현재 상담의 메시지 가져오기
async function getRecentMessages(chatId, limit = 10) {
  if (!chatId) return [];
  try {
    const res = await fetch(`${CT_API}/user-chats/${chatId}/messages?limit=${limit}&order=desc`, {
      headers: ctHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.messages || [];
  } catch { return []; }
}

// 고객의 과거 상담 목록 가져오기
async function getPastChats(userId, currentChatId, limit = 3) {
  if (!userId) return [];
  try {
    const res = await fetch(`${CT_API}/users/${userId}/user-chats?limit=${limit + 1}&state=closed`, {
      headers: ctHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const chats = (data.userChats || [])
      .filter(c => c.id !== currentChatId)
      .slice(0, limit);
    return chats.map(c => ({
      id: c.id,
      summary: c.summarizedMessage || c.name || '過去の問い合わせ',
    }));
  } catch { return []; }
}

// 메시지 링크 생성
function buildChatLink(workspace, chatId) {
  return `https://desk.channel.io/${workspace}/user-chats/${chatId}`;
}

// ============================================================
// Claude API: 매크로 추천
// ============================================================
async function recommendMacros(customerText, chat) {
  if (!ANTHROPIC_API_KEY || !customerText) return [];

  const prompt = `以下の顧客からの問い合わせ内容を分析して、対応に使えるマクロのタイトルと使用理由を提案してください。

【顧客の問い合わせ内容】
${customerText}

以下のJSON形式のみで回答してください（コードブロック不要）:
{
  "recommendations": [
    { "title": "マクロタイトル（#で検索できる名前）", "reason": "このマクロをおすすめする理由（20字以内）" },
    { "title": "...", "reason": "..." },
    { "title": "...", "reason": "..." }
  ]
}

マクロタイトルは「Feat_ALF_設定案内」「対応_確認中」「終了_お礼」のような形式で、最大3件提案してください。`;

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 500,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    const data = await res.json();
    const text = (data.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : {};
    return parsed.recommendations || [];
  } catch { return []; }
}

// Claude API: 답변 초안 생성
async function generateDraftAnswer(customerText) {
  if (!ANTHROPIC_API_KEY || !customerText) return '';

  const prompt = `以下の顧客からの問い合わせに対して、チャネルトークのサポート担当者として丁寧な回答の初稿を生成してください。
  
【顧客の問い合わせ】
${customerText}

自然な敬語で、100〜200字程度の回答を生成してください。プレースホルダー（例: [注文番号]）を活用してください。`;

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 500,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    const data = await res.json();
    return (data.content || []).filter(c => c.type === 'text').map(c => c.text).join('').trim();
  } catch { return ''; }
}

// ============================================================
// Snippet Model 빌더
// ============================================================
function buildSnippetResponse({ userName, customerText, historySummary, macroRecommendations, chatId }) {
  const layout = [];

  // 고객 이름
  layout.push({
    type: 'text',
    value: `👤 ${userName}`,
    style: 'bold',
  });

  // 현재 문의 내용 요약
  if (customerText) {
    layout.push({ type: 'divider' });
    layout.push({ type: 'text', value: '💬 現在の問い合わせ', style: 'muted' });
    layout.push({ type: 'text', value: customerText.slice(0, 100) + (customerText.length > 100 ? '...' : '') });
  }

  // 매크로 추천
  if (macroRecommendations.length > 0) {
    layout.push({ type: 'divider' });
    layout.push({ type: 'text', value: '📋 おすすめマクロ', style: 'muted' });
    macroRecommendations.forEach(m => {
      layout.push({
        type: 'text',
        value: `# ${m.title}  →  ${m.reason}`,
      });
    });
    layout.push({
      type: 'button',
      id: 'btn-more-macros',
      label: '🔄 他のマクロを提案',
      action: { type: 'submit' },
      style: 'secondary',
    });
  } else {
    layout.push({ type: 'divider' });
    layout.push({
      type: 'button',
      id: 'btn-more-macros',
      label: '📋 マクロを提案する',
      action: { type: 'submit' },
      style: 'primary',
    });
  }

  // 답변 초안 생성 버튼
  layout.push({
    type: 'button',
    id: 'btn-draft-answer',
    label: '✦ 回答の初稿を生成',
    action: { type: 'submit' },
    style: 'secondary',
  });

  // 과거 상담 이력
  if (historySummary) {
    layout.push({ type: 'divider' });
    layout.push({ type: 'text', value: '📂 過去の問い合わせ履歴', style: 'muted' });
    layout.push({ type: 'text', value: historySummary });
  }

  return { version: 'v0', layout };
}

function buildMacroListResponse(macros) {
  const layout = [];
  layout.push({ type: 'text', value: '📋 おすすめマクロ（再提案）', style: 'muted' });
  if (macros.length > 0) {
    macros.forEach(m => {
      layout.push({ type: 'text', value: `# ${m.title}  →  ${m.reason}` });
    });
  } else {
    layout.push({ type: 'text', value: '該当するマクロが見つかりませんでした' });
  }
  layout.push({
    type: 'button',
    id: 'btn-draft-answer',
    label: '✦ 回答の初稿を生成',
    action: { type: 'submit' },
    style: 'secondary',
  });
  return { version: 'v0', layout };
}

function buildDraftResponse(draft) {
  const layout = [];
  layout.push({ type: 'text', value: '✦ 回答の初稿', style: 'muted' });
  layout.push({ type: 'text', value: draft || '初稿を生成できませんでした' });
  layout.push({
    type: 'button',
    id: 'btn-more-macros',
    label: '📋 マクロを再提案',
    action: { type: 'submit' },
    style: 'secondary',
  });
  return { version: 'v0', layout };
}

// ============================================================
// Request type 감지
// ============================================================
function detectRequestType(body) {
  // Submit: componentId가 있으면
  if (body.componentId) return 'submit';
  // Initialize: user 정보가 있으면
  if (body.user) return 'initialize';
  return 'unknown';
}
