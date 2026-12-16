/**
 * TURMESTER game master: generates challenges and judges answers with OpenAI (server-side only).
 * When no OPENAI_API_KEY is configured, a practice engine (fixed bank + keyword rubric) keeps the
 * game playable; every response is labelled `fallback` so the UI and /api/health stay honest.
 */

import { CATEGORIES, DIFFICULTIES } from './catalog.js';

const CHALLENGE_SYSTEM = `You are Turmester, the charismatic game master of TURMESTER, a fast multiplayer 3D outdoor-adventure quiz game played by friends on phones and computers.
Each round you invent ONE fresh, original challenge. Vary formats: trail knowledge, navigation, first aid, wildlife, weather, geography, survival, general knowledge and creative writing.
Rules:
- The prompt is self-contained and answerable in 1-4 sentences by anyone, no multiple choice.
- Follow the requested category and difficulty exactly (easy = one clear idea, medium = two ideas or a short explanation, hard = three ideas, trade-offs or multi-step reasoning).
- Never reuse a title from the "avoid" list or a question already asked.
- Give a short hint (one sentence) and a concise model answer as "guidance" listing the facts or qualities a great answer should include.
- timeLimitSec: 60-120 seconds, tuned to difficulty.
- Reply with JSON only: {"category","difficulty","title","prompt","hint","guidance","timeLimitSec"}.`;

const JUDGE_SYSTEM = `You are Turmester, the fair game master of TURMESTER.
You score every player's answer to the same challenge from 0-100 with a consistent rubric applied equally to all players:
- 90-100: complete, accurate, insightful, well explained (all key points in the guidance).
- 70-89: mostly correct with minor gaps.
- 50-69: partially correct, some key points missing.
- 30-49: brief or vague, only one relevant point.
- 0-29: off-topic, incorrect, or no meaningful content.
For creative challenges, reward originality, vivid detail and following the format instructions, not keyword matches.
Judge the meaning, not spelling or length. Give every player a short explanation (max 180 characters) of WHY they received their score, mentioning what was strong and what was missing.
Reply with JSON only: {"evaluations":[{"playerId":"...","score":0-100,"feedback":"..."}]} including every player exactly once.`;

const STOPWORDS = new Set([
  'the', 'and', 'that', 'this', 'with', 'from', 'into', 'your', 'you', 'are', 'for', 'not', 'but', 'can', 'will',
  'what', 'when', 'where', 'which', 'why', 'how', 'their', 'they', 'them', 'then', 'than', 'over', 'under', 'about',
  'have', 'has', 'more', 'most', 'some', 'any', 'one', 'two', 'three', 'its', 'our', 'out', 'use', 'used', 'using',
  'would', 'should', 'could', 'also', 'like', 'such', 'each', 'because', 'while', 'before', 'after', 'between',
]);

const D = (category, difficulty, title, prompt, hint, guidance, timeLimitSec) => ({
  category, difficulty, title, prompt, hint, guidance, timeLimitSec,
});

const BANK = [
  D('Nature', 'easy', 'Tree clues',
    'Without cutting it down, name two clues in a living tree\'s shape or bark that hint at the conditions where it grew.',
    'Think about wind, light and snow.',
    'flag-shaped or lopsided branches, a lean away from prevailing wind, thick bark on the sunny side, moss on the shaded side, stunted growth on exposed ridges.',
    80),
  D('Nature', 'easy', 'Dawn chorus',
    'Why do birds sing most intensely around dawn, and what does a silent forest at dawn suggest?',
    'Think territory, sound and food.',
    'males defend territory and attract mates, calm cool air carries sound farther, it is too dark to feed efficiently, silence can signal a predator or disturbance.',
    80),
  D('Nature', 'medium', 'Lake layers',
    'On a hot summer day the lake surface is warm but your feet feel cold two metres down. Explain what is happening and why mixing matters for fish.',
    'Warm water floats.',
    'thermal stratification, warm less dense layer floats above cold dense water, wind mixing and autumn turnover distribute oxygen and nutrients.',
    100),
  D('Nature', 'medium', 'Valley cold pools',
    'Why do mountain valleys often feel colder at night than the slopes just above them, and where would a smart camper pitch the tent?',
    'Cold air is heavy.',
    'cold dense air drains downhill and pools on valley floors, frost and fog collect there, so camp on a slope or shelf above the hollow.',
    100),
  D('Nature', 'hard', 'Ridge without eagles',
    'A ridge loses its top predator, the eagle. Explain two changes that ripple through the ridge ecosystem.',
    'Start with prey, then plants.',
    'prey such as rabbits and small mammals multiply and overgraze plants, songbird and rodent balance shifts, invasive species or disease may spread, the ecosystem grows less resilient.',
    120),
  D('Nature', 'hard', 'Fire-adapted forest',
    'Explain how a forest adapted to frequent low fires differs from one that never burned, and why that matters after a dry summer.',
    'Think bark and lower branches.',
    'thick corky bark, tall crowns with clear lower branches, serotinous cones, open sunlit understorey; overcrowded unburned forest carries ladder fuel and burns hotter and out of control.',
    120),

  D('Geography', 'easy', 'Contour clues',
    'On a topographic map, tightly spaced contour lines point to what terrain? And what does a line of V shapes pointing uphill show?',
    'Close lines are steep.',
    'closely spaced contours mean a steep slope, V shapes pointing uphill mark a valley or stream, and following that gives the gentlest route.',
    80),
  D('Geography', 'easy', 'Earth\'s longest rivers',
    'Name the two longest rivers on Earth and say which continent each one flows across.',
    'One is in Africa, one in South America.',
    'the Nile in Africa and the Amazon in South America; bonus for noting the Amazon carries more water or the Nile is about 6650 km long.',
    75),
  D('Geography', 'medium', 'Compass drift',
    'Far from built-up areas in the northern hemisphere, your compass needle sits slightly away from where satellites say north is. Explain why and name the effect.',
    'It depends on where you stand.',
    'magnetic declination (magnetic variation), the angle between magnetic north and true north, it depends on location and drifts slowly over years.',
    95),
  D('Geography', 'medium', 'Rain shadow',
    'A moist wind blows from the sea onto a coastal mountain range. Describe the land on the far side of the range and explain why it is like that.',
    'What happens when air rises?',
    'air rises, cools and rains out on the windward side, dry air descends and warms on the lee side, creating a rain shadow desert or dry grassland.',
    100),
  D('Geography', 'hard', 'Two lake giants',
    'Compare the Caspian Sea and Lake Baikal in one sentence each: what kind of water body each is and what makes Baikal special.',
    'One is salty, the other deep.',
    'the Caspian is the largest inland body of water and actually a saltwater lake, Baikal is the deepest and oldest freshwater lake holding about a fifth of Earth\'s fresh surface water.',
    110),
  D('Geography', 'hard', 'Watershed and divide',
    'Explain what a watershed is and why the ridge divide matters to a hiker checking the weather forecast.',
    'Where does rain end up?',
    'a watershed is all the land draining into one river or lake, separated from the next by a drainage divide along ridges, so weather and river flow differ on opposite sides.',
    105),

  D('General knowledge', 'easy', 'Clockwise compass',
    'Name the four main compass directions in English and give the order clockwise.',
    'Never eat shredded wheat.',
    'north, east, south, west reading clockwise, often remembered with a mnemonic such as never eat shredded wheat.',
    60),
  D('General knowledge', 'easy', 'First aid basics',
    'Name the emergency phone number used across Europe and the one in North America. What is your very first check when someone is unresponsive?',
    'Check response and breathing.',
    '112 in Europe and 911 in North America; check response and breathing, call for help, then start CPR or the recovery position as needed.',
    80),
  D('General knowledge', 'medium', 'Shortest shadow',
    'The sun rises in the east. At what point of the day is your shadow shortest, and why?',
    'Think height of the sun.',
    'around local solar noon when the sun is highest in the sky, so shadows are shortest; lag slightly differs by location and season.',
    80),
  D('General knowledge', 'medium', 'Park versus World Heritage',
    'Explain the difference between a national park and a UNESCO World Heritage Site, giving one example of each.',
    'One is national, one is international.',
    'a national park is an area protected by one country (Yellowstone, Plitvice Lakes), UNESCO World Heritage is an international list of sites of outstanding cultural or natural value (Grand Canyon, Galapagos).',
    100),
  D('General knowledge', 'hard', 'Why stars wheel',
    'Why do stars appear to rotate around a point near the north star during one night, and how long does one full turn take exactly?',
    'Earth spins.',
    'Earth rotates west to east once a day while stars stay fixed, so they appear to circle Polaris; one exact turn is a sidereal day, about 23 h 56 min.',
    115),
  D('General knowledge', 'hard', 'Single pulley',
    'A hiker lifts a 20 kg pack with a single fixed pulley. Name the force needed and one reason the pulley still makes the lift easier.',
    '200 newtons is the weight.',
    'about 200 N of force (20 kg x 10 m/s2), a fixed pulley only changes direction but is smoother, reduces friction and spares the back; mechanical advantage needs a movable pulley.',
    115),

  D('Creativity', 'easy', 'Name that trail',
    'Invent a short, evocative name for a walking trail that climbs past a mossy waterfall and crosses a wooden bridge. Say in one sentence why it fits.',
    'Paint a picture in three words.',
    'original name, vivid imagery tied to the waterfall or bridge, and a clear reason connecting the name to the landscape.',
    75),
  D('Creativity', 'easy', 'Campfire twist',
    'Write a two-sentence campfire story about finding a lantern in the woods that ends with a surprising twist.',
    'Two sentences only.',
    'exactly two complete sentences, an opening scene, a clear surprise or twist at the end, original imagery, coherent.',
    90),
  D('Creativity', 'medium', 'Four-word slogan',
    'Write a four-word slogan that would convince families to spend a weekend exploring the forest, then explain your choice in one sentence.',
    'Exactly four words.',
    'exactly four words, catchy and family friendly, clearly tied to forest adventure or togetherness, and a brief rationale that matches the slogan.',
    85),
  D('Creativity', 'medium', 'Ridgeline recipe',
    'Invent a hot drink a hiker can make on a tiny stove with at most three ingredients. Give it a catchy name and the steps.',
    'Three ingredients or fewer.',
    'three or fewer realistic ingredients, stove-only steps, a memorable drink name, safe and tasty sounding.',
    95),
  D('Creativity', 'hard', 'Postcard from the lake',
    'Write a postcard of at most 50 words from an explorer on a lake at sunset. Include one sensory detail, one small problem and a hopeful ending.',
    'Keep it under 50 words.',
    'a short postcard under 50 words, concrete sensory detail, a small conflict such as a storm or lost paddle, and a hopeful resolved ending.',
    110),
  D('Creativity', 'hard', 'New map symbol',
    'Invent a brand-new symbol for a hidden place on trail maps, describe what it means and where you would print it on the map.',
    'Shouldn\'t be obvious at first sight.',
    'original non-obvious symbol, clear meaning, sensible placement at a junction or in the legend, and an explanation of how hikers use it.',
    100),

  D('Outdoor activities', 'easy', 'Leave no trace',
    'List three Leave No Trace principles you would follow on a weekend forest hike.',
    'Plan, pack, respect.',
    'plan ahead, stay on durable surfaces, pack out all waste, leave what you find, keep campfires small, respect wildlife, be considerate of others.',
    85),
  D('Outdoor activities', 'easy', 'Leafy vine warning',
    'You brush a leafy vine on the trail and suspect poison ivy. What do you do straight away and what must you avoid?',
    'Leaves of three, let it be.',
    'wash skin with soap and water or rinse with clean water within minutes, do not scratch, keep it off your face, wash clothes and gear, never burn the plant.',
    90),
  D('Outdoor activities', 'medium', 'Small safe campfire',
    'You have a fire ring and plenty of dead wood. Describe how you would build a small campfire that lights easily and stays under control.',
    'Tinder first, small wood next.',
    'check fire rules and clear the area, use tinder, small sticks then larger wood, teepee or log-cabin shape, small diameter dead wood, keep the fire small and attended, douse and stir until cold.',
    100),
  D('Outdoor activities', 'medium', 'Crossing a stream',
    'You must cross a knee-deep stream with a backpack. Describe how you would cross safely and what you should never carry in your hands.',
    'Face upstream.',
    'scout a shallow line, unbuckle your pack chest strap, face upstream, use a pole, shuffle sideways or diagonally, never carry a knife or phone in your hands.',
    100),
  D('Outdoor activities', 'hard', 'Dusk ridge navigation',
    'At dusk you must walk 400 metres from camp to a ridge viewpoint and back without a phone. Give a simple repeatable method to avoid getting lost.',
    'Bearing, paces, landmarks.',
    'take a compass bearing and note a landmark, walk on that bearing counting paces, mark the return bearing, carry a headlamp and whistle, turn back before dark or use lights.',
    110),
  D('Outdoor activities', 'hard', 'Reading a river',
    'From the bank, name three visual signs that a river section is fast or dangerous, and describe what a safe crossing looks like.',
    'Dark water is deep water.',
    'smooth glassy surface over a submerged rock, fast churning water, dark deep pools, undercut banks and fallen trees are dangerous; a safe crossing is a shallow gentle riffle with uniform small ripples.',
    115),

  D('Wilderness skills', 'easy', 'Rule of threes',
    'In a survival situation, why is shelter often more urgent than food, and what is the rule of threes?',
    'Minutes, hours, days, weeks.',
    'rule of threes: about three minutes without air, three hours without shelter in harsh weather, three days without water, three weeks without food; hypothermia kills faster than hunger.',
    85),
  D('Wilderness skills', 'easy', 'Whistle signal',
    'You have a whistle and a torch on an open ridge at dusk. How would you signal rescuers and why does the pattern matter?',
    'Triple everything.',
    'three whistle blasts and three light flashes is the universal distress signal, pause and repeat, stay on open ground, conserve energy between signals.',
    90),
  D('Wilderness skills', 'medium', 'Soaked and shivering',
    'A friend on a ridge walk is soaked, shivering hard and getting clumsy. Name your first three actions in order.',
    'Stop heat loss first.',
    'shelter from wind and rain, remove wet clothing and add dry insulation, slow gentle rewarming with a warm sweet drink; avoid alcohol and sudden direct heat.',
    110),
  D('Wilderness skills', 'medium', 'Bearing on the move',
    'Explain how to take a compass bearing to a visible hilltop and then walk on that bearing through the forest.',
    'Align, turn, keep the needle.',
    'sight the hilltop, align the compass direction of travel with it, rotate the bezel so north matches the needle, hold the needle in the arrow and count paces on that bearing.',
    105),
  D('Wilderness skills', 'hard', 'Lost at sunset',
    'You are lost in unfamiliar hills 90 minutes before sunset with a phone at 8% battery and a full water bottle. Give your plan in priority order.',
    'Stop, signal, shelter.',
    'stop and stay found, move to open ground, conserve battery, send location and SOS then airplane mode, layer up and eat and drink, build shelter and signal with light or bright colour.',
    120),
  D('Wilderness skills', 'hard', 'The bowline',
    'What is a bowline knot used for, how do you tie one, and why does it matter that it does not slip?',
    'A fixed loop that never tightens.',
    'it makes a fixed loop that neither slips nor tightens; form a small loop, pass the end up through it, around the standing part and back down; used for rescue, attaching to trees or anchors, easy to untie after load.',
    115),
];

const BANK_BY_KEY = (category, difficulty) => BANK.filter((entry) => entry.category === category && entry.difficulty === difficulty);

const clampInt = (value, min, max, fallback) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
};

const cleanText = (value, max = 600) =>
  String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function parseJsonReply(text) {
  let body = String(text ?? '').trim();
  const fence = body.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) body = fence[1].trim();
  const first = body.indexOf('{');
  const last = body.lastIndexOf('}');
  if (first >= 0 && last > first) body = body.slice(first, last + 1);
  return JSON.parse(body);
}

function normalizeChallenge(raw, fallback = {}) {
  const category = CATEGORIES.includes(raw?.category)
    ? raw.category
    : CATEGORIES.includes(fallback.category) ? fallback.category : 'Nature';
  const difficulty = DIFFICULTIES.includes(raw?.difficulty)
    ? raw.difficulty
    : DIFFICULTIES.includes(fallback.difficulty) ? fallback.difficulty : 'medium';
  return {
    category,
    difficulty,
    title: cleanText(raw?.title, 80) || cleanText(fallback.title, 80) || 'Trail challenge',
    prompt: cleanText(raw?.prompt, 420) || cleanText(fallback.prompt, 420) || 'Describe your best idea for surviving on the trail.',
    hint: cleanText(raw?.hint, 140) || cleanText(fallback.hint, 140) || 'Think about the basics.',
    guidance: cleanText(raw?.guidance, 420) || cleanText(fallback.guidance, 420) || 'Look for a clear, complete and accurate answer.',
    timeLimitSec: clampInt(raw?.timeLimitSec, 45, 150, clampInt(fallback.timeLimitSec, 45, 150, 100)),
  };
}

function terms(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 3 && !STOPWORDS.has(word));
}

function practiceEvaluate(challenge, submissions) {
  const category = challenge?.category || 'Nature';
  const reference = `${challenge?.guidance ?? ''} ${challenge?.hint ?? ''}`.toLowerCase();
  const refTerms = new Set(terms(reference));

  const evaluations = submissions.map((submission) => {
    const answer = String(submission.answer ?? '').trim();
    const words = answer.split(/\s+/).filter(Boolean);
    const answerTerms = new Set(terms(answer));
    const matched = [...answerTerms].filter((word) => refTerms.has(word));
    const sentences = answer.split(/[.!?]+/).filter((part) => part.trim().length > 3).length;

    let score;
    let feedback;
    if (words.length < 2) {
      score = 4;
      feedback = 'Practice rubric: almost no content to score. Add a clear, complete answer next time.';
    } else if (category === 'Creativity') {
      score = 34 + Math.min(36, words.length * 0.8) + Math.min(18, sentences * 6) + Math.min(12, matched.length * 4);
      score = Math.round(Math.max(15, Math.min(98, score)));
      feedback = `Practice rubric: creative answer with ${words.length} words and ${sentences} sentence(s), ${matched.length} relevant idea(s) - ${score >= 75 ? 'vivid and well shaped' : score >= 55 ? 'good effort, add more detail' : 'develop the idea further'}.`;
    } else {
      const coverage = matched.length;
      const lengthBonus = Math.min(20, Math.max(0, (words.length - 4) * 1.2));
      score = 22 + Math.min(60, coverage * 14) + lengthBonus + Math.min(8, sentences * 3);
      if (coverage === 0) score = Math.min(score, 32);
      if (coverage >= 4 && words.length >= 12) score = Math.max(score, 72);
      score = Math.round(Math.max(0, Math.min(100, score)));
      feedback = coverage === 0
        ? 'Practice rubric: no key ideas matched the model answer - aim at the facts the question asks for.'
        : `Practice rubric: matched ${coverage} key idea(s) (${matched.slice(0, 4).join(', ')}) with ${words.length} words - ${score >= 80 ? 'strong, complete answer' : score >= 55 ? 'solid, add the remaining key points' : 'correct direction, needs more detail'}.`;
    }
    return { playerId: submission.playerId, score, feedback: feedback.slice(0, 180) };
  });

  return { source: 'fallback', evaluations };
}

export function createAI(options = {}) {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY ?? '';
  const enabled = options.enabled ?? Boolean(String(apiKey).trim());
  const model = options.model ?? process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
  const baseUrl = String(options.baseUrl ?? process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/+$/, '');

  async function chatJson(system, user, { temperature = 0.8, timeoutMs = 25000 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          temperature,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`OpenAI HTTP ${response.status}`);
      const payload = await response.json();
      const content = payload?.choices?.[0]?.message?.content;
      if (!content) throw new Error('Empty OpenAI reply');
      return parseJsonReply(content);
    } finally {
      clearTimeout(timer);
    }
  }

  function pickPracticeChallenge({ roundNumber, category, difficulty, avoidTitles = [] }) {
    const used = new Set(avoidTitles.map((title) => String(title).toLowerCase()));
    const requestedCategory = CATEGORIES.includes(category) ? category : null;
    const requestedDifficulty = DIFFICULTIES.includes(difficulty) ? difficulty : 'medium';

    // 1) exact category + difficulty, unused
    let pool = BANK_BY_KEY(requestedCategory, requestedDifficulty).filter((entry) => !used.has(entry.title.toLowerCase()));
    // 2) rotate category if the exact category is exhausted
    if (pool.length === 0 && requestedCategory) {
      for (const offset of [1, 2, 3, 4, 5]) {
        const alt = CATEGORIES[(CATEGORIES.indexOf(requestedCategory) + offset) % CATEGORIES.length];
        const candidates = BANK_BY_KEY(alt, requestedDifficulty).filter((entry) => !used.has(entry.title.toLowerCase()));
        if (candidates.length > 0) {
          pool = candidates;
          break;
        }
      }
    }
    // 3) any unused challenge in the category
    if (pool.length === 0) {
      pool = BANK.filter((entry) =>
        (!requestedCategory || entry.category === requestedCategory) && !used.has(entry.title.toLowerCase()),
      );
    }
    // 4) complete bank exhausted: remix entry by round number so the game stays unlimited
    if (pool.length === 0) {
      const base = BANK[(Math.max(1, Number(roundNumber) || 1) - 1) % BANK.length];
      return {
        ...base,
        category: requestedCategory || base.category,
        difficulty: requestedDifficulty,
        title: `${base.title} (remix ${Math.max(1, Number(roundNumber) || 1)})`,
      };
    }
    const index = Math.abs((Number(roundNumber) || 1) * 7 + used.size) % pool.length;
    return { ...pool[index], difficulty: requestedDifficulty };
  }

  async function generateChallenge(params = {}) {
    const { roundNumber = 1, previousTitle = null, category = null, difficulty = null, avoidTitles = [] } = params;
    const avoid = [...new Set([previousTitle, ...avoidTitles].filter(Boolean))].slice(-30);
    const requestedCategory = CATEGORIES.includes(category) ? category : null;
    const requestedDifficulty = DIFFICULTIES.includes(difficulty) ? difficulty : 'medium';

    if (options.generateChallenge) {
      const custom = await options.generateChallenge(params);
      const normalized = normalizeChallenge(custom, { category: requestedCategory || undefined, difficulty: requestedDifficulty });
      return { ...normalized, source: custom?.source || 'custom' };
    }

    if (enabled) {
      try {
        const reply = await chatJson(
          CHALLENGE_SYSTEM,
          `Round ${roundNumber}. Category: ${requestedCategory || 'any (pick a fresh one)'}. Difficulty: ${requestedDifficulty}.
${previousTitle ? `Previous challenge: ${previousTitle}.\n` : ''}Avoid these titles: ${avoid.length ? avoid.join(' | ') : 'none yet'}.`,
        );
        const challenge = normalizeChallenge(reply, { category: requestedCategory || undefined, difficulty: requestedDifficulty });
        if (requestedCategory) challenge.category = requestedCategory;
        challenge.difficulty = requestedDifficulty;
        return { ...challenge, source: 'openai' };
      } catch (error) {
        console.warn(`[turmester] AI challenge generation failed (${error.message}); practice challenge used.`);
      }
    }

    const fallbackEntry = pickPracticeChallenge({ roundNumber, category: requestedCategory, difficulty: requestedDifficulty, avoidTitles: avoid });
    const normalized = normalizeChallenge(fallbackEntry, fallbackEntry);
    return { ...normalized, difficulty: requestedDifficulty, source: 'fallback' };
  }

  async function evaluateAnswers(params = {}) {
    const { challenge, submissions = [] } = params;
    if (options.evaluateAnswers) {
      const custom = await options.evaluateAnswers(params);
      return { source: custom?.source || 'custom', evaluations: custom?.evaluations || [] };
    }

    if (enabled) {
      try {
        if (submissions.length === 0) return { source: 'openai', evaluations: [] };
        const reply = await chatJson(
          JUDGE_SYSTEM,
          `Challenge (${challenge?.category} / ${challenge?.difficulty}): ${challenge?.title}\nPrompt: ${challenge?.prompt}\nModel answer / guidance: ${challenge?.guidance}\n\nPlayer answers (JSON): ${JSON.stringify(
            submissions.map((sub) => ({ playerId: sub.playerId, name: sub.name, answer: sub.answer })),
          )}`,
          { temperature: 0.1, timeoutMs: 35000 },
        );
        const rows = Array.isArray(reply?.evaluations) ? reply.evaluations : [];
        const byId = new Map(rows.map((row) => [String(row.playerId), row]));
        const evaluations = submissions.map((submission) => {
          const row = byId.get(String(submission.playerId));
          if (!row) {
            return { playerId: submission.playerId, score: 0, feedback: 'The game master did not return a score for this answer.' };
          }
          return {
            playerId: submission.playerId,
            score: clampInt(row.score, 0, 100, 0),
            feedback: cleanText(row.feedback, 180) || 'Scored by the game master.',
          };
        });
        return { source: 'openai', evaluations };
      } catch (error) {
        console.warn(`[turmester] AI scoring failed (${error.message}); practice rubric used.`);
      }
    }

    return practiceEvaluate(challenge, submissions);
  }

  return { enabled, model, source: enabled ? 'openai' : 'fallback', generateChallenge, evaluateAnswers };
}
