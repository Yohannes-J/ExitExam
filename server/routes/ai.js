import express from 'express';
import Result from '../models/Result.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

// Use the lightest stable model with the highest free-tier quota
const GEMINI_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';

// Wait ms milliseconds
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Call Gemini with up to 3 retries on 429/503
async function callGemini(apiKey, prompt, attempt = 0) {
  const res = await fetch(`${GEMINI_URL}?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 4096 },
    }),
  });

  if ((res.status === 429 || res.status === 503) && attempt < 3) {
    // exponential backoff: 2s, 4s, 8s
    await sleep(2000 * Math.pow(2, attempt));
    return callGemini(apiKey, prompt, attempt + 1);
  }

  return res;
}

// Build the prompt for a batch of questions
function buildPrompt(questionBlocks) {
  return `You are an educational assistant helping students understand their exam results.

For each question below, provide a clear explanation.
Return ONLY a valid JSON array with exactly ${questionBlocks.length} objects, one per question, in order.
Each object must have these fields:
- "concept": one sentence naming the core concept being tested
- "correctExplanation": 2-3 sentences explaining why the correct answer is correct
- "wrongExplanation": 1-2 sentences explaining why the student answer was wrong, or "Great job, your answer was correct!" if they got it right
- "optionExplanations": object with keys matching the options e.g. {"A":"...","B":"..."} for mcq/truefalse, or {} for short/essay
- "studyTip": one actionable study tip related to this concept
- "searchQuery": 3-6 words suitable as a Wikipedia search for the core concept

IMPORTANT: Return raw JSON only. No markdown. No code fences. No comments.

${questionBlocks.join('\n\n')}`;
}

// Extract and parse JSON array from raw Gemini text
function parseJsonArray(raw) {
  // Find the first [ and last ] and extract everything between them
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('No JSON array found in response');
  }
  const cleaned = raw.slice(start, end + 1).trim();
  return JSON.parse(cleaned);
}

/**
 * POST /api/ai/explain/:resultId
 */
router.post('/explain/:resultId', protect, async (req, res) => {
  try {
    const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

    if (!GEMINI_API_KEY) {
      return res.status(503).json({
        message: 'AI explanations are not configured. Add GEMINI_API_KEY to the server environment.',
      });
    }

    const result = await Result.findById(req.params.resultId).populate('exam');
    if (!result) return res.status(404).json({ message: 'Result not found' });

    if (
      result.student.toString() !== req.user._id.toString() &&
      req.user.role !== 'admin' &&
      req.user.role !== 'teacher'
    ) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const exam = result.exam;
    const questions = exam.questions;

    // Build one block per question
    const questionBlocks = questions.map((q, i) => {
      const ans = result.answers[i];

      const correctOptionText =
        q.type === 'truefalse'
          ? q.correctIndex === 0 ? 'True' : 'False'
          : q.options?.[q.correctIndex] ?? q.correctText ?? '';

      const studentAnswer =
        q.type === 'short' || q.type === 'essay'
          ? ans?.textAnswer || '(not answered)'
          : q.type === 'truefalse'
          ? ans?.selectedIndex === 0 ? 'True' : ans?.selectedIndex === 1 ? 'False' : '(not answered)'
          : q.options?.[ans?.selectedIndex] ?? '(not answered)';

      const optionsList =
        q.type === 'mcq'
          ? q.options.map((o, j) => `  ${String.fromCharCode(65 + j)}. ${o}`).join('\n')
          : q.type === 'truefalse'
          ? '  A. True\n  B. False'
          : null;

      return [
        `--- Question ${i + 1} ---`,
        `Type: ${q.type || 'mcq'}`,
        `Question: ${q.text}`,
        q.code ? `Code:\n${q.code}` : null,
        optionsList ? `Options:\n${optionsList}` : null,
        `Correct answer: ${correctOptionText}`,
        `Student answered: ${studentAnswer}`,
        `Student was correct: ${ans?.isCorrect ? 'Yes' : 'No'}`,
      ]
        .filter(Boolean)
        .join('\n');
    });

    // Split into batches of 5 questions to stay under token limits
    const BATCH_SIZE = 5;
    const batches = [];
    for (let i = 0; i < questionBlocks.length; i += BATCH_SIZE) {
      batches.push(questionBlocks.slice(i, i + BATCH_SIZE));
    }

    const allExplanations = [];

    for (let b = 0; b < batches.length; b++) {
      const batch = batches[b];
      const prompt = buildPrompt(batch);

      const geminiRes = await callGemini(GEMINI_API_KEY, prompt);

      if (!geminiRes.ok) {
        const errText = await geminiRes.text();
        console.error(`Gemini error on batch ${b + 1}:`, geminiRes.status, errText.slice(0, 500));
        return res.status(502).json({
          message: `AI service error (${geminiRes.status}). Please try again in a moment.`,
        });
      }

      const geminiData = await geminiRes.json();
      const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || '';

      if (!rawText) {
        console.error(`Gemini empty response on batch ${b + 1}`);
        return res.status(502).json({ message: 'AI returned an empty response. Please try again.' });
      }

      let batchExplanations;
      try {
        batchExplanations = parseJsonArray(rawText);
      } catch (parseErr) {
        console.error(`JSON parse failed on batch ${b + 1}.`);
        console.error('Parse error:', parseErr.message);
        console.error('Raw text length:', rawText.length);
        console.error('First 200 chars:', rawText.slice(0, 200));
        console.error('Last 200 chars:', rawText.slice(-200));
        return res.status(502).json({
          message: 'AI returned an unexpected format. Please try again.',
          debug: rawText.slice(0, 800),
        });
      }

      allExplanations.push(...batchExplanations);

      // Small delay between batches to avoid rate limits
      if (b < batches.length - 1) await sleep(1000);
    }

    const enriched = allExplanations.map((exp) => ({
      ...exp,
      wikiLink: exp.searchQuery
        ? `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(exp.searchQuery)}`
        : null,
    }));

    res.json({ explanations: enriched });
  } catch (err) {
    console.error('AI explain error:', err);
    res.status(500).json({ message: err.message || 'Failed to generate explanations.' });
  }
});

export default router;
