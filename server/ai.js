/**
 * TURMESTER game master: generates challenges and judges answers with OpenAI (server-side only).
 * When no OPENAI_API_KEY is configured, a deterministic practice engine keeps the game playable
 * and every response is labelled `fallback` so the UI can be honest about the mode.
 */

const CHALLENGE_SYSTEM = `You are Turmester, the charismatic game master of TURMESTER, a fast outdoor-adventure quiz game played by friends on their phones.
Each round you invent ONE fresh, original challenge. Vary formats from round to round: trail knowledge, navigation, weather reading, wilderness survival, campcraft, nature facts, outdoor riddles, geography, teamwork scenarios and practical "what would you do" judgement calls.
Rules:
- Never repeat a previous question or reuse its wording.
- The question must be answerable in a short typed answer (1-4 sentences) on a phone, with no research.
- Keep it fun, family-friendly and safe. Never suggest physically dangerous actions.
- Return strict JSON with exactly these keys: category, title, prompt, hint, guidance, difficulty, timeLimitSec.
- prompt is the full question text. hint is one short nudge. guidance describes what a great 0-100 answer includes (not the answer itself).
- difficulty is one of: easy, medium, hard. timeLimitSec is an integer between 60 and 150.`;

const JUDGE_SYSTEM = `You are Turmester's judge for an outdoor-adventure quiz game.
Score every player answer from 0 to 100:
- 0: empty, nonsensical, or completely off-topic.
- 1-40: weak, vague or mostly wrong.
- 41-70: reasonable, partly correct, missing depth.
- 71-90: strong, accurate and specific.
- 91-100: exceptional, complete, insightful.
Reward accuracy, specificity and practical judgement. Judge only what the player wrote. Be fair to short answers that still hit the key idea.
Return strict JSON: {"evaluations":[{"playerId":"<same id as input>","score":<integer 0-100>,"feedback":"<one encouraging, specific sentence under 180 characters>"}]}
Include exactly one evaluation for every submission, using the same playerId values.`;

const FALLBACK_CHALLENGES = [
  {
    category: 'Navigation',
    title: 'Sun and shadow',
    prompt:
      'You are hiking a forest trail in the northern hemisphere. It is mid-morning and your shadow stretches to your left. Which rough direction are you walking, and how do you know?',
    hint: 'Think about where the sun sits at mid-morning.',
    guidance: 'Names the sun in the east/southeast, shadows pointing west/northwest, so walking direction is roughly north.',
    difficulty: 'easy',
    timeLimitSec: 90,
  },
  {
    category: 'Wilderness first aid',
    title: 'Cold, wet and shivering',
    prompt:
      'A friend on a ridge walk is soaked through, shivering hard and getting clumsy. Name the first three things you do for suspected hypothermia, in order.',
    hint: 'Shelter, insulation, slow rewarming.',
    guidance: 'Mentions moving out of wind/rain, removing wet clothes and insulating with dry layers/sleeping bag, gentle slow rewarming, warm sweet drink, and avoiding rapid direct heat or alcohol.',
    difficulty: 'medium',
    timeLimitSec: 120,
  },
  {
    category: 'Weather reading',
    title: 'The cloud on the peak',
    prompt:
      'The summit is wrapped in a smooth, rising cloud bank with dark flat bases, and the air smells metallic. What weather change is likely and what should your group do?',
    hint: 'A growing cumulus cloud can turn into something bigger.',
    guidance: 'Recognises developing cumulonimbus / thunderstorm risk, lightning danger, descending below treeline or into a valley away from ridges and lone trees, avoiding exposed water.',
    difficulty: 'medium',
    timeLimitSec: 120,
  },
  {
    category: 'Outdoor riddle',
    title: 'The trail that vanishes',
    prompt:
      'I am always ahead of you on the trail, I never speak, I disappear when you stop to rest, and the faster you run the longer I stretch behind. What am I?',
    hint: 'Look down when you walk.',
    guidance: 'Identifies footprint/trail marks or shadow; best answer explains why it vanishes when you stop and stretches with speed.',
    difficulty: 'easy',
    timeLimitSec: 75,
  },
  {
    category: 'Campcraft',
    title: 'Campaway rules',
    prompt:
      'You arrive at a wild campsite at dusk with tents, a stove and a food bag. List four decisions that make your camp safe and low-impact tonight.',
    hint: 'Think about water, dead wood, food storage and fire.',
    guidance: 'Mentions camping well away from water and flood lines, respecting local campfire rules, storing food away from the tent, leaving no trace, pitching in wind shelter, and checking for dead branches overhead.',
    difficulty: 'easy',
    timeLimitSec: 100,
  },
  {
    category: 'Nature knowledge',
    title: 'Reading a tree',
    prompt:
      'Name two things you can read from the shape and bark of a tree in a windswept mountain forest, and explain one of them.',
    hint: 'Prevailing wind and sun shape how trees grow.',
    guidance: 'Mentions flag-shaped branches / leaning away from prevailing wind, moss and snow preferring one side, stunted growth at higher altitude, and explains one accurately.',
    difficulty: 'easy',
    timeLimitSec: 90,
  },
  {
    category: 'Survival priority',
    title: 'Lost at golden hour',
    prompt:
      'You are lost in unfamiliar hills, 90 minutes before sunset, with a phone at 8% battery and a full water bottle. State your plan in priority order.',
    hint: 'The golden rule is to stop, think, plan and stay found.',
    guidance: 'Names stopping immediately, staying on or near the trail, avoiding walking in the dark, conserving phone battery (airplane mode, SOS message with coordinates), sheltering/warming, and signalling with light or colour.',
    difficulty: 'hard',
    timeLimitSec: 120,
  },
  {
    category: 'Geography',
    title: 'Lines on the map',
    prompt:
      'On a topographic map, what do tightly spaced contour lines tell you, and what does a line of V-shapes pointing uphill mean for your route?',
    hint: 'Contour spacing is slope; the V shapes are valleys.',
    guidance: 'Explains close contours mean a steep slope, and V-shaped contours pointing uphill indicate a valley/stream drainage, useful for a route that avoids climbing out of the valley.',
    difficulty: 'medium',
    timeLimitSec: 100,
  },
  {
    category: 'Teamwork',
    title: 'The slowest hiker',
    prompt:
      'Your group of six has 4 km left to camp, sunset in 60 minutes, and one hiker is struggling with blisters. What do you decide together, and why?',
    hint: 'Safety beats the itinerary.',
    guidance: 'Suggests stopping to treat blisters, redistributing heavy kit, slowing to the slowest or sending people ahead to set up camp, sharing light, and briefing everyone instead of splitting carelessly.',
    difficulty: 'medium',
    timeLimitSec: 110,
  },
  {
    category: 'Outdoor science',
    title: 'Why dew at dawn',
    prompt:
      'Why is grass often soaked at sunrise on a clear night, and what does a clear, calm evening tell you about the temperature by dawn?',
    hint: 'It is about cooling air losing its ability to hold moisture.',
    guidance: 'Explains that clear skies let heat radiate away and surfaces cool below the dew point; mentions fog forming in valleys and colder dawn temperatures.',
    difficulty: 'medium',
    timeLimitSec: 100,
  },
  {
    category: 'Navigation',
    title: 'Crossing a river',
    prompt:
      'You must cross a knee-deep river with a backpack. Describe how you would cross safely and what should never be carried in your hands.',
    hint: 'Think about weight, support and river reading.',
    guidance: 'Mentions scouting a safe shallow line, unbuckling pack straps so it can be dropped, crossing with a trekking pole or in a group triangle, facing upstream, and never putting knife, phone or drawn maps in your hands.',
    difficulty: 'medium',
    timeLimitSec: 110,
  },
  {
    category: 'Leave no trace',
    title: 'Seven principles',
    prompt: 'List three of the "leave no trace" principles you would apply on a weekend wilderness hike.',
    hint: 'Pack it in; respect wildlife; plan ahead.',
    guidance: 'Any three sensible principles: plan ahead and prepare, travel and camp on durable surfaces, dispose of waste properly, leave what you find, minimise campfire impacts, respect wildlife, be considerate of others.',
    difficulty: 'easy',
    timeLimitSec: 90,
  },
  {
    category: 'Outdoor riddle',
    title: 'The silent guide',
    prompt: 'I sing when the wind rushes through me, I point the way on every ridge, and the older I grow the more shape I give to the forest. What am I?',
    hint: 'You lean on me for shelter.',
    guidance: 'Identifies a tree / ridge tree, with a plausible reasoning about wind-shaped growth; bonus if the answer is coherent and explained.',
    difficulty: 'easy',
    timeLimitSec: 80,
  },
  {
    category: 'Survival signal',
    title: 'Three of anything',
    prompt:
      'A search team is scanning the valley. You have a whistle, a torch and a bright orange tent. Describe how you would signal for rescue and why three is the magic number.',
    hint: 'Three bursts = distress in the wilderness.',
    guidance: 'Mentions three of anything (three whistle blasts, three flashes, three fires/tent pulses) as the universal distress pattern, pausing between groups, staying visible near open ground, conserving energy between signals.',
    difficulty: 'medium',
    timeLimitSec: 100,
  },
];

const STOPWORDS = new Set(
  'the and that with your from this they them then than when what which where who whom how why for you are was were will would should could have has had not into about over under just like more most some very also only also what while their there here been being both each such can may might must does did doing done a an of in on to it its is be as at or by'.split(
    ' ',
  ),
);

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 1);
}

function extractKeywords(text) {
  const words = tokenize(text);
  const seen = new Set();
  const out = [];
  for (const word of words) {
    if (word.length < 4 || STOPWORDS.has(word) || seen.has(word)) continue;
    seen.add(word);
    out.push(word.replace(/['-]+$/g, ''));
  }
  return out;
}

function clampScore(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
}

function shortFeedback(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 220) : 'Scored by Turmester.';
}

function parseJson(text) {
  let body = String(text ?? '').trim();
  if (body.startsWith('```')) {
    body = body.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  }
  try {
    return JSON.parse(body);
  } catch {
    /* fall through to brace scan */
  }
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(body.slice(start, end + 1));
    } catch {
      /* fall through */
    }
  }
  throw new Error('Model did not return valid JSON');
}

function fallbackChallenge(roundNumber = 1) {
  const index = (Math.max(1, roundNumber) - 1 + FALLBACK_CHALLENGES.length) % FALLBACK_CHALLENGES.length;
  const base = FALLBACK_CHALLENGES[index];
  return {
    category: base.category,
    title: base.title,
    prompt: base.prompt,
    hint: base.hint,
    guidance: base.guidance,
    difficulty: roundNumber > 8 ? 'hard' : base.difficulty,
    timeLimitSec: base.timeLimitSec,
  };
}

function normalizeChallenge(json, roundNumber) {
  const prompt = String(json?.prompt ?? '').trim();
  if (prompt.length < 12) throw new Error('Generated question was empty');
  const difficulty = ['easy', 'medium', 'hard'].includes(json?.difficulty) ? json.difficulty : 'medium';
  const timeLimit = Number(json?.timeLimitSec);
  return {
    category: String(json?.category ?? 'Adventure').trim().slice(0, 40) || 'Adventure',
    title: String(json?.title ?? `Round ${roundNumber}`).trim().slice(0, 80) || `Round ${roundNumber}`,
    prompt: prompt.slice(0, 700),
    hint: String(json?.hint ?? '').trim().slice(0, 160) || 'Think about what matters most in this situation.',
    guidance: String(json?.guidance ?? '').trim().slice(0, 400) || 'Reward accurate, specific and practical answers.',
    difficulty,
    timeLimitSec: Number.isFinite(timeLimit) && timeLimit > 0 ? Math.max(45, Math.min(180, Math.round(timeLimit))) : 100,
  };
}

function fallbackEvaluate(challenge, submissions) {
  const keywordSource = `${challenge?.guidance ?? ''} ${challenge?.prompt ?? ''}`;
  const keywords = extractKeywords(keywordSource);
  return submissions.map((submission) => {
    const answerWords = tokenize(submission.answer);
    const answerSet = new Set(answerWords);
    const hits = [];
    for (const keyword of keywords) {
      const stem = keyword.length > 5 ? keyword.slice(0, Math.max(4, keyword.length - 2)) : keyword;
      const matched = answerWords.some(
        (word) => word === keyword || (word.length >= 4 && (word.startsWith(stem) || keyword.startsWith(word.slice(0, 4)))),
      );
      if (matched || answerSet.has(keyword)) hits.push(keyword);
    }
    const coverage = keywords.length ? Math.min(1, hits.length / Math.min(6, keywords.length)) : 0;
    const richness = Math.min(1, answerWords.length / 26);
    const score = clampScore(20 + coverage * 55 + richness * 25);
    const matched = [...new Set(hits)].slice(0, 4);
    const feedback = matched.length
      ? `Practice scoring (no AI key configured): covered key ideas such as ${matched.join(', ')}. More specific detail earns a higher score.`
      : 'Practice scoring (no AI key configured): name the concrete ideas and steps from the brief to score higher.';
    return { playerId: submission.playerId, score, feedback: shortFeedback(feedback) };
  });
}

export function createAI(env = process.env) {
  const apiKey = String(env.OPENAI_API_KEY || '').trim();
  const model = String(env.OPENAI_MODEL || 'gpt-4o-mini').trim();
  const baseUrl = String(env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const enabled = apiKey.length > 0;

  async function chatJson({ messages, temperature, maxTokens }) {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok) {
      let detail = '';
      try {
        detail = (await response.text()).replace(/\s+/g, ' ').slice(0, 240);
      } catch {
        /* ignore body read failure */
      }
      throw new Error(`OpenAI request failed with ${response.status}${detail ? `: ${detail}` : ''}`);
    }
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content ?? '';
    return parseJson(content);
  }

  async function generateChallenge({ roundNumber = 1, previousTitle = null } = {}) {
    if (!enabled) return { ...fallbackChallenge(roundNumber), source: 'fallback' };
    try {
      const instruction = `Create the challenge for round ${roundNumber}.${
        previousTitle ? ` Do not repeat or reuse the topic of the previous challenge ("${previousTitle}").` : ''
      }`;
      const json = await chatJson({
        messages: [
          { role: 'system', content: CHALLENGE_SYSTEM },
          { role: 'user', content: instruction },
        ],
        temperature: 0.95,
        maxTokens: 800,
      });
      return { ...normalizeChallenge(json, roundNumber), source: 'openai' };
    } catch (error) {
      console.warn(`[turmester] AI challenge generation failed, serving a practice challenge: ${error.message}`);
      return { ...fallbackChallenge(roundNumber), source: 'fallback' };
    }
  }

  async function evaluateAnswers({ challenge, submissions = [] }) {
    if (submissions.length === 0) return { evaluations: [], source: 'none' };
    if (!enabled) return { evaluations: fallbackEvaluate(challenge, submissions), source: 'fallback' };
    try {
      const payload = {
        challenge: {
          category: challenge?.category,
          title: challenge?.title,
          prompt: challenge?.prompt,
          guidance: challenge?.guidance,
        },
        submissions: submissions.map((submission) => ({
          playerId: submission.playerId,
          name: submission.name,
          answer: submission.answer,
        })),
      };
      const json = await chatJson({
        messages: [
          { role: 'system', content: JUDGE_SYSTEM },
          { role: 'user', content: JSON.stringify(payload) },
        ],
        temperature: 0.2,
        maxTokens: 1400,
      });
      const list = Array.isArray(json?.evaluations) ? json.evaluations : [];
      const byId = new Map(list.map((entry) => [String(entry?.playerId ?? ''), entry]));
      const evaluations = submissions.map((submission) => {
        const entry = byId.get(submission.playerId) ?? {};
        return {
          playerId: submission.playerId,
          score: clampScore(entry.score ?? 0),
          feedback: shortFeedback(entry.feedback),
        };
      });
      return { evaluations, source: 'openai' };
    } catch (error) {
      console.warn(`[turmester] AI answer evaluation failed, using practice scoring: ${error.message}`);
      return { evaluations: fallbackEvaluate(challenge, submissions), source: 'fallback' };
    }
  }

  return { enabled, model, generateChallenge, evaluateAnswers };
}
