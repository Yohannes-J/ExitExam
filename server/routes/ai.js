import express from 'express';
import Result from '../models/Result.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

const GEMINI_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent';

/**
 * POST /api/ai/explain/:resultId
 */
router.post('/explain/:resultId', protect, async (req, res) => {
  try {
    // Read key at request time (not module load time) so Render env vars are picked up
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

    const prompt = `You are an educational assistant helping students understand their exam results.

For each question below, provide a clear explanation.
Return ONLY a valid JSON array with exactly ${questions.length} objects, one per question, in order.
Each object must have these fields (use double quotes for all keys and string values):
- "concept": one sentence naming the core concept being tested
- "correctExplanation": 2-3 sentences explaining why the correct answer is correct
- "wrongExplanation": 1-2 sentences explaining why the student answer was wrong, or "Great job, your answer was correct!" if they got it right
- "optionExplanations": object with keys "A","B","C","D" (only for mcq/truefalse, use empty object {} for short/essay)
- "studyTip": one actionable study tip related to this concept
- "searchQuery": 3-6 words suitable as a Wikipedia search for the core concept

IMPORTANT: Return raw JSON only. No markdown. No code fences. No comments. No trailing commas.

${questionBlocks.join('\n\n')}`;

    const geminiRes = await fetch(`${GEMINI_URL}?key=${GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 8192,
        },
      }),
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error('Gemini API error status:', geminiRes.status, errText.slice(0, 1000));
      // Send the actual Gemini error back so we can read it in the browser
      return res.status(502).json({
        message: `Gemini error ${geminiRes.status}: ${errText.slice(0, 300)}`,
      });
    }

    const geminiData = await geminiRes.json();
    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    if (!rawText) {
      console.error('Gemini returned empty text. Full response:', JSON.stringify(geminiData).slice(0, 500));
      return res.status(502).json({ message: 'AI returned an empty response. Please try again.' });
    }

    // Aggressively strip any wrapping the model adds
    const cleaned = rawText
      .replace(/^[\s\S]*?(\[)/m, '[')   // remove anything before the first [
      .replace(/\]\s*[\s\S]*$/, ']')    // remove anything after the last ]
      .trim();

    let explanations;
    try {
      explanations = JSON.parse(cleaned);
    } catch (parseErr) {
      console.error('JSON parse failed. Raw text sample:', rawText.slice(0, 800));
      return res.status(502).json({
        message: 'AI returned an unexpected format. Please try again.',
      });
    }

    if (!Array.isArray(explanations)) {
      return res.status(502).json({ message: 'AI response was not an array. Please try again.' });
    }

    const enriched = explanations.map((exp) => ({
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
