import express from 'express';
import Result from '../models/Result.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent';

/**
 * POST /api/ai/explain/:resultId
 * Returns AI-generated explanations for every question in the given result.
 * Each explanation includes:
 *  - why the correct answer is correct
 *  - why each wrong option is wrong (for MCQ/T-F)
 *  - a short concept explanation
 *  - a Wikipedia search link for further reading
 */
router.post('/explain/:resultId', protect, async (req, res) => {
  try {
    if (!GEMINI_API_KEY) {
      return res.status(503).json({ message: 'AI explanations are not configured. Add GEMINI_API_KEY to the server environment.' });
    }

    const result = await Result.findById(req.params.resultId).populate('exam');
    if (!result) return res.status(404).json({ message: 'Result not found' });

    // Only the student who owns the result or an admin may request explanations
    if (
      result.student.toString() !== req.user._id.toString() &&
      req.user.role !== 'admin' &&
      req.user.role !== 'teacher'
    ) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const exam = result.exam;
    const questions = exam.questions;

    // Build a single prompt that asks Gemini to explain all questions at once.
    // We ask for JSON back so we can parse it reliably.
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

For each question below, provide a clear explanation in the following JSON structure.
Return ONLY a valid JSON array with ${questions.length} objects, one per question, in order.
Each object must have exactly these fields:
{
  "concept": "one sentence naming the core concept being tested",
  "correctExplanation": "2-3 sentences explaining why the correct answer is correct",
  "wrongExplanation": "1-2 sentences explaining why the student's wrong answer was incorrect (write 'Great job, your answer was correct!' if they got it right)",
  "optionExplanations": { "A": "...", "B": "...", "C": "...", "D": "..." },  // only for MCQ/true-false, omit for short/essay
  "studyTip": "one actionable study tip related to this concept",
  "searchQuery": "a precise Wikipedia search query (3-6 words) for the core concept"
}

${questionBlocks.join('\n\n')}

Return only the JSON array, no markdown, no code fences.`;

    const geminiRes = await fetch(`${GEMINI_URL}?key=${GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 8192,
        },
      }),
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error('Gemini API error:', errText);
      return res.status(502).json({ message: 'AI service returned an error. Please try again.' });
    }

    const geminiData = await geminiRes.json();
    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    // Strip markdown code fences if Gemini wraps in them
    const cleaned = rawText.replace(/^```[a-z]*\n?/i, '').replace(/```\s*$/i, '').trim();

    let explanations;
    try {
      explanations = JSON.parse(cleaned);
    } catch {
      console.error('Failed to parse Gemini response:', cleaned.slice(0, 500));
      return res.status(502).json({ message: 'AI returned an unexpected format. Please try again.' });
    }

    // Attach Wikipedia links based on the searchQuery field
    const enriched = explanations.map((exp) => ({
      ...exp,
      wikiLink: exp.searchQuery
        ? `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(exp.searchQuery)}`
        : null,
    }));

    res.json({ explanations: enriched });
  } catch (err) {
    console.error('AI explain error:', err);
    res.status(500).json({ message: 'Failed to generate explanations.' });
  }
});

export default router;
