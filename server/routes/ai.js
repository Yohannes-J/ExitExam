import express from 'express';
import Result from '../models/Result.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

const GEMINI_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    await sleep(2000 * Math.pow(2, attempt));
    return callGemini(apiKey, prompt, attempt + 1);
  }
  return res;
}

function parseJsonObject(raw) {
  const start = raw.indexOf('{');
  if (start === -1) throw new Error('No JSON object found');

  let text = raw.slice(start);

  // Try to parse as-is first
  const end = text.lastIndexOf('}');
  if (end !== -1) {
    try { return JSON.parse(text.slice(0, end + 1)); } catch {}
  }

  // Response was truncated — try to close any open string and the object
  // Strip the last incomplete value and close the JSON
  text = text
    .replace(/,\s*"[^"]*"\s*:\s*"[^"]*$/, '')  // remove last incomplete key:value
    .replace(/,\s*"[^"]*"\s*$/, '')              // remove last incomplete key
    .replace(/,\s*$/, '');                        // remove trailing comma

  if (!text.endsWith('}')) text += '}';
  if (!text.startsWith('{')) throw new Error('Cannot recover JSON');

  return JSON.parse(text);
}

/**
 * POST /api/ai/explain/:resultId/:questionIndex
 * Explains a single question by its index in the exam.
 */
router.post('/explain/:resultId/:questionIndex', protect, async (req, res) => {
  try {
    const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
    if (!GEMINI_API_KEY) {
      return res.status(503).json({ message: 'AI not configured. Add GEMINI_API_KEY on the server.' });
    }

    const qIndex = parseInt(req.params.questionIndex, 10);
    if (isNaN(qIndex) || qIndex < 0) {
      return res.status(400).json({ message: 'Invalid question index.' });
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

    const q = result.exam.questions[qIndex];
    const ans = result.answers[qIndex];
    if (!q) return res.status(404).json({ message: 'Question not found' });

    const correctText =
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
        ? q.options.map((o, j) => `${String.fromCharCode(65 + j)}. ${o}`).join('\n')
        : q.type === 'truefalse' ? 'A. True\nB. False' : null;

    const prompt = `You are an educational assistant. Explain this exam question briefly.
Return ONLY a single JSON object with these fields. Keep every value SHORT (max 20 words each):
{
  "concept": "core concept in max 10 words",
  "correctExplanation": "why correct answer is right in max 20 words",
  "wrongExplanation": "why student was wrong in max 15 words, or just: Correct",
  "optionExplanations": { "A": "max 10 words", "B": "max 10 words", ... one key per option },
  "studyTip": "max 15 words",
  "searchQuery": "3 words for Wikipedia"
}
No markdown. No code fences. Raw JSON only. Stop after the closing brace.

Question: ${q.text}
${q.code ? `Code:\n${q.code}` : ''}
${optionsList ? `Options:\n${optionsList}` : ''}
Correct answer: ${correctText}
Student answered: ${studentAnswer}
Student was correct: ${ans?.isCorrect ? 'Yes' : 'No'}`;

    const geminiRes = await callGemini(GEMINI_API_KEY, prompt);

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error('Gemini error:', geminiRes.status, errText.slice(0, 300));
      return res.status(502).json({ message: `AI service error (${geminiRes.status}). Try again.` });
    }

    const geminiData = await geminiRes.json();
    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    if (!rawText) {
      console.error('Gemini empty response. Full:', JSON.stringify(geminiData).slice(0, 300));
      return res.status(502).json({ message: 'AI returned empty response. Try again.' });
    }

    let explanation;
    try {
      explanation = parseJsonObject(rawText);
      console.log('Parsed explanation keys:', Object.keys(explanation));
      console.log('optionExplanations:', JSON.stringify(explanation.optionExplanations));
    } catch {
      console.error('Parse failed. Raw:', rawText.slice(0, 300));
      return res.status(502).json({ message: 'AI returned unexpected format. Try again.' });
    }

    explanation.wikiLink = explanation.searchQuery
      ? `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(explanation.searchQuery)}`
      : null;

    res.json({ explanation });
  } catch (err) {
    console.error('AI explain error:', err);
    res.status(500).json({ message: err.message || 'Failed to generate explanation.' });
  }
});

export default router;
