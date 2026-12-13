import { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import api from '../api/axios';

/* ── small sub-component: explanation panel for one question ── */
function ExplanationPanel({ exp, q }) {
  const optionKeys = exp.optionExplanations ? Object.keys(exp.optionExplanations) : [];
  return (
    <div className="mt-3 rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-sm space-y-3">
      {/* concept badge */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1.5 bg-blue-600 text-white text-xs font-semibold px-2.5 py-1 rounded-full">
          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.347.347A3.001 3.001 0 0112 21a3.001 3.001 0 01-2.07-.82l-.347-.347z" />
          </svg>
          Concept
        </span>
        <span className="text-blue-800 font-medium">{exp.concept}</span>
      </div>

      {/* correct answer explanation */}
      <div>
        <p className="text-xs font-semibold text-emerald-700 uppercase tracking-wide mb-1">✓ Why the correct answer is correct</p>
        <p className="text-gray-700 leading-relaxed">{exp.correctExplanation}</p>
      </div>

      {/* wrong answer explanation */}
      {exp.wrongExplanation && !exp.wrongExplanation.startsWith('Great job') && (
        <div>
          <p className="text-xs font-semibold text-red-600 uppercase tracking-wide mb-1">✗ Why your answer was wrong</p>
          <p className="text-gray-700 leading-relaxed">{exp.wrongExplanation}</p>
        </div>
      )}

      {/* per-option breakdown for MCQ */}
      {optionKeys.length > 0 && (q?.type === 'mcq' || !q?.type || q?.type === 'truefalse') && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Option breakdown</p>
          <div className="space-y-1.5">
            {optionKeys.map((key) => (
              <div key={key} className="flex gap-2 text-xs text-gray-600">
                <span className="shrink-0 font-bold text-gray-500 w-4">{key}.</span>
                <span>{exp.optionExplanations[key]}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* study tip */}
      {exp.studyTip && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex gap-2 items-start">
          <span className="text-amber-500 mt-0.5 shrink-0">💡</span>
          <p className="text-amber-800 text-xs leading-relaxed">{exp.studyTip}</p>
        </div>
      )}

      {/* Wikipedia link */}
      {exp.wikiLink && (
        <a
          href={exp.wikiLink}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800 hover:underline font-medium transition"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
          </svg>
          Read more on Wikipedia →
        </a>
      )}
    </div>
  );
}

/* ── main page ── */
export default function ResultDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // AI explanation state
  const [explanations, setExplanations] = useState(null);   // array once loaded
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [openExp, setOpenExp] = useState({});               // { [qIndex]: bool }

  const isFresh = location.state?.fresh;

  useEffect(() => {
    api.get(`/results/${id}`)
      .then((res) => setResult(res.data))
      .catch((err) => setError(err.response?.data?.message || 'Failed to load result'))
      .finally(() => setLoading(false));
  }, [id]);

  const formatTime = (secs) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    return `${m}m ${s}s`;
  };

  const fetchExplanations = async () => {
    setAiLoading(true);
    setAiError('');
    try {
      const { data } = await api.post(`/ai/explain/${id}`);
      setExplanations(data.explanations);
      // auto-open all questions
      const all = {};
      data.explanations.forEach((_, i) => { all[i] = true; });
      setOpenExp(all);
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to generate explanations. Please try again.';
      const debug = err.response?.data?.debug || '';
      setAiError(msg + (debug ? '\n\nRAW: ' + debug : ''));
    } finally {
      setAiLoading(false);
    }
  };

  const toggleExp = (i) => setOpenExp((prev) => ({ ...prev, [i]: !prev[i] }));

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div>
    </div>
  );

  if (error) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="text-center">
        <p className="text-red-600 mb-4 text-sm">{error}</p>
        <button onClick={() => navigate('/results')} className="bg-indigo-600 text-white px-6 py-2 rounded-lg">Back</button>
      </div>
    </div>
  );

  const exam = result.exam;
  const correctCount = result.answers?.filter(a => a.isCorrect).length || 0;
  const wrongCount = (exam.questions?.length || 0) - correctCount;

  return (
    <div className="min-h-screen bg-gray-50 py-6 px-4">
      <div className="max-w-4xl mx-auto xl:px-8">

        {/* ── score card ── */}
        <div className="rounded-2xl shadow-lg mb-6 overflow-hidden">
          <div className={`h-1.5 w-full ${result.passed ? 'bg-gradient-to-r from-emerald-400 to-green-500' : 'bg-gradient-to-r from-red-400 to-rose-500'}`} />
          <div className={`p-6 sm:p-8 ${result.passed ? 'bg-gradient-to-br from-emerald-600 to-green-700' : 'bg-gradient-to-br from-red-600 to-rose-700'} text-white`}>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-semibold px-3 py-1 rounded-full mb-3 bg-white/20 text-white">
                  <span className={`w-2 h-2 rounded-full ${result.passed ? 'bg-green-300' : 'bg-red-300'}`}></span>
                  {result.passed ? 'PASSED' : 'FAILED'}
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold mb-1">
                  {result.passed ? 'Well Done!' : 'Keep Trying'}
                </h1>
                <p className="text-white/70 text-sm">{exam.title} · {exam.subject}</p>
              </div>
              <div className="text-center sm:text-right">
                <div className="text-5xl sm:text-6xl font-black tabular-nums">{result.percentage}%</div>
                <div className="text-white/60 text-xs mt-1">Pass mark: {exam.passingScore}%</div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 mt-6 pt-5 border-t border-white/20">
              {[
                { label: 'Score', value: `${result.score}/${result.totalPoints}` },
                { label: 'Correct', value: correctCount },
                { label: 'Time Taken', value: formatTime(result.timeTaken) },
              ].map(({ label, value }) => (
                <div key={label} className="text-center">
                  <div className="text-xl sm:text-2xl font-bold">{value}</div>
                  <div className="text-white/60 text-xs mt-0.5">{label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── summary stats ── */}
        <div className="grid grid-cols-3 gap-3 mb-6">
          {[
            { label: 'Total Questions', value: exam.questions?.length || 0, color: 'bg-indigo-50 text-indigo-700 border-indigo-100' },
            { label: 'Correct', value: correctCount, color: 'bg-emerald-50 text-emerald-700 border-emerald-100' },
            { label: 'Wrong / Skipped', value: wrongCount, color: 'bg-red-50 text-red-700 border-red-100' },
          ].map(({ label, value, color }) => (
            <div key={label} className={`rounded-xl border p-3 sm:p-4 text-center ${color}`}>
              <div className="text-2xl sm:text-3xl font-bold">{value}</div>
              <div className="text-xs mt-0.5 opacity-80">{label}</div>
            </div>
          ))}
        </div>

        {/* ── AI explanation CTA ── */}
        <div className="bg-white rounded-2xl shadow-sm border border-blue-100 p-5 mb-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center shrink-0 shadow-sm">
                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.347.347A3.001 3.001 0 0112 21a3.001 3.001 0 01-2.07-.82l-.347-.347z" />
                </svg>
              </div>
              <div>
                <h3 className="font-bold text-gray-800 text-sm">AI Question Explanations</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Get a full explanation for every question — why each option is right or wrong, the core concept, a study tip, and a Wikipedia link.
                </p>
              </div>
            </div>
            {!explanations ? (
              <button
                onClick={fetchExplanations}
                disabled={aiLoading}
                className="shrink-0 flex items-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-semibold px-4 py-2.5 rounded-xl transition text-sm shadow-sm whitespace-nowrap"
              >
                {aiLoading ? (
                  <>
                    <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                    </svg>
                    Generating…
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                    </svg>
                    Explain All Questions
                  </>
                )}
              </button>
            ) : (
              <span className="shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-100 px-3 py-1.5 rounded-full">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                Explanations ready
              </span>
            )}
          </div>
          {aiError && (
            <p className="mt-3 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 whitespace-pre-wrap break-all">{aiError}</p>
          )}
          {aiLoading && (
            <div className="mt-3 flex items-center gap-2 text-xs text-blue-600">
              <svg className="w-3.5 h-3.5 animate-spin shrink-0" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
              </svg>
              Analysing {exam.questions?.length} questions with AI — this takes about 10–15 seconds…
            </div>
          )}
        </div>

        {/* ── answer review ── */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden mb-6">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <h2 className="font-bold text-gray-800 text-base sm:text-lg">Answer Review</h2>
            <span className="text-xs text-gray-400">{exam.questions?.length} questions</span>
          </div>

          {/* desktop table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  <th className="text-left px-5 py-3 font-semibold text-gray-500 text-xs uppercase tracking-wide w-12">#</th>
                  <th className="text-left px-5 py-3 font-semibold text-gray-500 text-xs uppercase tracking-wide">Question & Choices</th>
                  <th className="text-center px-5 py-3 font-semibold text-gray-500 text-xs uppercase tracking-wide w-24">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {exam.questions?.map((q, i) => {
                  const ans = result.answers[i];
                  const isCorrect = ans?.isCorrect;
                  const selected = ans?.selectedIndex;
                  const exp = explanations?.[i];

                  return (
                    <tr key={i} className={`transition ${isCorrect ? 'hover:bg-gray-50/80' : 'bg-red-50/20 hover:bg-red-50/40'}`}>
                      <td className="px-5 py-4 text-gray-400 font-mono text-xs align-top">{i + 1}</td>
                      <td className="px-5 py-4">
                        <p className="text-gray-800 font-medium text-sm leading-snug mb-3">{q.text}</p>
                        {q.code && (
                          <pre className="mb-3 bg-gray-900 text-green-400 rounded-lg p-2.5 text-xs font-mono overflow-x-auto whitespace-pre">
                            {q.code}
                          </pre>
                        )}

                        {/* MCQ / True-False options */}
                        {(q.type === 'mcq' || !q.type || q.type === 'truefalse') && (
                          <div className="space-y-1.5">
                            {(q.type === 'truefalse' ? ['True', 'False'] : q.options).map((opt, j) => {
                              const isCorrectOpt = j === q.correctIndex;
                              const isSelected = j === selected;
                              const isWrongSelected = isSelected && !isCorrect;
                              let rowClass = 'text-gray-500 bg-transparent';
                              if (isCorrectOpt && isSelected) rowClass = 'bg-emerald-100 text-emerald-800 font-semibold';
                              else if (isCorrectOpt) rowClass = 'bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200';
                              else if (isWrongSelected) rowClass = 'bg-red-100 text-red-800 font-semibold';
                              return (
                                <div key={j} className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs ${rowClass}`}>
                                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                                    isCorrectOpt && isSelected ? 'bg-emerald-500 text-white'
                                    : isCorrectOpt ? 'bg-emerald-400 text-white'
                                    : isWrongSelected ? 'bg-red-500 text-white'
                                    : 'bg-gray-200 text-gray-500'
                                  }`}>
                                    {q.type === 'truefalse' ? (j === 0 ? 'T' : 'F') : String.fromCharCode(65 + j)}
                                  </span>
                                  <span className="flex-1">{opt}</span>
                                  {isCorrectOpt && !isWrongSelected && <span className="ml-auto text-emerald-600 font-semibold text-xs shrink-0">✓ Correct</span>}
                                  {isWrongSelected && <span className="ml-auto text-red-500 font-semibold text-xs shrink-0">✗ Your answer</span>}
                                </div>
                              );
                            })}
                            {(selected === -1 || selected === undefined) && (
                              <p className="text-xs text-gray-400 italic px-3">— Not answered</p>
                            )}
                          </div>
                        )}

                        {/* short / essay */}
                        {(q.type === 'short' || q.type === 'essay') && (
                          <div className="space-y-2">
                            <div className="bg-gray-50 border border-gray-200 rounded-lg p-3">
                              <p className="text-xs text-gray-400 mb-1 font-semibold uppercase tracking-wide">Your Answer</p>
                              <p className="text-sm text-gray-800 whitespace-pre-wrap">
                                {ans?.textAnswer || <span className="italic text-gray-400">Not answered</span>}
                              </p>
                            </div>
                            {q.correctText && (
                              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                                <p className="text-xs text-emerald-600 mb-1 font-semibold uppercase tracking-wide">
                                  {q.type === 'essay' ? 'Grading Notes' : 'Expected Answer'}
                                </p>
                                <p className="text-sm text-emerald-800">{q.correctText}</p>
                              </div>
                            )}
                            <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                              ⏳ This question is graded manually by the teacher.
                            </p>
                          </div>
                        )}

                        {/* AI explanation toggle */}
                        {exp && (
                          <div className="mt-3">
                            <button
                              onClick={() => toggleExp(i)}
                              className="flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800 font-medium transition"
                            >
                              <svg className={`w-3.5 h-3.5 transition-transform ${openExp[i] ? 'rotate-90' : ''}`}
                                fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                              </svg>
                              {openExp[i] ? 'Hide explanation' : 'Show AI explanation'}
                            </button>
                            {openExp[i] && <ExplanationPanel exp={exp} q={q} />}
                          </div>
                        )}
                        {aiLoading && !exp && (
                          <div className="mt-3 flex items-center gap-1.5 text-xs text-blue-400">
                            <svg className="w-3 h-3 animate-spin shrink-0" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                            </svg>
                            Generating explanation…
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-4 text-center align-top pt-5">
                        {isCorrect ? (
                          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-emerald-100 text-emerald-600 font-bold text-base">✓</span>
                        ) : (
                          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-red-100 text-red-600 font-bold text-base">✗</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* mobile cards */}
          <div className="sm:hidden divide-y divide-gray-50">
            {exam.questions?.map((q, i) => {
              const ans = result.answers[i];
              const isCorrect = ans?.isCorrect;
              const selected = ans?.selectedIndex;
              const exp = explanations?.[i];

              return (
                <div key={i} className={`p-4 ${isCorrect ? '' : 'bg-red-50/40'}`}>
                  <div className="flex items-start gap-3 mb-3">
                    <span className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${isCorrect ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'}`}>
                      {isCorrect ? '✓' : '✗'}
                    </span>
                    <p className="text-gray-800 font-medium text-sm">{q.text}</p>
                  </div>
                  {q.code && (
                    <pre className="bg-gray-900 text-green-400 rounded-lg p-2.5 mb-3 text-xs font-mono overflow-x-auto whitespace-pre ml-9">
                      {q.code}
                    </pre>
                  )}
                  <div className="ml-9 space-y-1.5">
                    {(q.type === 'mcq' || !q.type || q.type === 'truefalse') && (
                      (q.type === 'truefalse' ? ['True', 'False'] : q.options).map((opt, j) => (
                        <div key={j} className={`text-xs px-3 py-1.5 rounded-lg flex items-center gap-2 ${
                          j === q.correctIndex ? 'bg-emerald-100 text-emerald-800 font-semibold'
                          : j === selected && !isCorrect ? 'bg-red-100 text-red-800'
                          : 'text-gray-500'
                        }`}>
                          <span className="font-bold w-4 shrink-0">
                            {q.type === 'truefalse' ? (j === 0 ? 'T' : 'F') : String.fromCharCode(65 + j)}.
                          </span>
                          <span>{opt}</span>
                          {j === q.correctIndex && !isCorrect && <span className="ml-auto text-emerald-600 text-xs">✓</span>}
                          {j === selected && !isCorrect && <span className="ml-auto text-red-500 text-xs">✗</span>}
                        </div>
                      ))
                    )}
                    {(q.type === 'short' || q.type === 'essay') && (
                      <div className="space-y-2">
                        <div className="bg-gray-50 border border-gray-200 rounded-lg p-2.5">
                          <p className="text-xs text-gray-400 mb-1">Your Answer</p>
                          <p className="text-xs text-gray-800 whitespace-pre-wrap">
                            {ans?.textAnswer || <span className="italic text-gray-400">Not answered</span>}
                          </p>
                        </div>
                        <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">⏳ Graded manually</p>
                      </div>
                    )}
                    {(q.type === 'mcq' || !q.type) && (selected === -1 || selected === undefined) && (
                      <p className="text-xs text-gray-400 italic px-3">Not answered</p>
                    )}

                    {/* AI explanation toggle – mobile */}
                    {exp && (
                      <div className="mt-2">
                        <button
                          onClick={() => toggleExp(i)}
                          className="flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800 font-medium transition"
                        >
                          <svg className={`w-3 h-3 transition-transform ${openExp[i] ? 'rotate-90' : ''}`}
                            fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                          </svg>
                          {openExp[i] ? 'Hide explanation' : 'Show AI explanation'}
                        </button>
                        {openExp[i] && <ExplanationPanel exp={exp} q={q} />}
                      </div>
                    )}
                    {aiLoading && !exp && (
                      <div className="mt-2 flex items-center gap-1.5 text-xs text-blue-400">
                        <svg className="w-3 h-3 animate-spin shrink-0" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                        </svg>
                        Generating…
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── bottom nav ── */}
        <div className="flex flex-col sm:flex-row gap-3">
          <button onClick={() => navigate('/dashboard')}
            className="flex-1 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-semibold py-3 rounded-xl transition text-sm shadow-sm shadow-indigo-200">
            ← Back to Dashboard
          </button>
          <button onClick={() => navigate('/results')}
            className="flex-1 border border-gray-200 hover:bg-gray-50 active:bg-gray-100 text-gray-700 font-semibold py-3 rounded-xl transition text-sm">
            View All Results
          </button>
        </div>
      </div>
    </div>
  );
}
