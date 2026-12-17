// Localised History-only labels, following the diagram kit's component-local
// en/hi tables (diagrams/kitText.js). They are presentation copy, not marking
// feedback conventions; keep them out of the marker's catalogue import tree.
// History reads the active language from useLanguage(), including switches.
const COPY = Object.freeze({
  en: Object.freeze({
    summary: 'Summary only. The question is unavailable on this device.',
    original: 'View saved working',
    details: 'View attempt details',
    repeatPractice: 'Repeat (practice only)',
    savedFeedback: 'Saved marking feedback',
    savedFeedbackTextOnly: 'The recorded text is shown below. Its positions on the original page are not available.',
    savedFeedbackExcluded: 'Some lines could not be read and were not checked.',
  }),
  hi: Object.freeze({
    summary: 'केवल सारांश। इस डिवाइस पर प्रश्न उपलब्ध नहीं है।',
    original: 'सहेजा गया हल देखें',
    details: 'प्रयास का विवरण देखें',
    repeatPractice: 'दोहराव (केवल अभ्यास)',
    savedFeedback: 'सहेजी गई जाँच की प्रतिक्रिया',
    savedFeedbackTextOnly: 'नीचे सहेजा गया टेक्स्ट दिखाया गया है। मूल पन्ने पर उसकी जगह उपलब्ध नहीं है।',
    savedFeedbackExcluded: 'कुछ पंक्तियाँ पढ़ी नहीं जा सकीं और उनकी जाँच नहीं हुई।',
  })
});

export function historyText(language) {
  return language === 'hi' ? COPY.hi : COPY.en;
}
