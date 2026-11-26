import type { Explanation, Letter, Question } from "./types";

type Row = [string, string, string, [string, string, string, string], Letter, string, string];
// [subject, topic, question, options, answer, explanation, common mistake]
const BANK: Row[] = [
  ["english", "Lexis and Structure", "Choose the word opposite in meaning to BENEVOLENT.", ["Kind", "Malicious", "Generous", "Charitable"], "B", "Benevolent means well-meaning and kind, so its antonym is malicious: wishing harm.", "Picking a synonym such as generous when the question asks for the opposite."],
  ["english", "Grammar: Concord", "Neither the teacher nor the students ___ present.", ["was", "were", "is", "has been"], "B", "With neither…nor the verb agrees with the nearer subject, 'students', which is plural.", "Agreeing the verb with the first subject, 'teacher'."],
  ["english", "Oral English", "Choose the word that rhymes with 'wait'.", ["weight", "wheat", "white", "wet"], "A", "'Weight' and 'wait' share the vowel /eɪ/ and the final /t/.", "Matching spelling instead of sound."],
  ["mathematics", "Algebra", "Solve 2x + 5 = 17.", ["4", "6", "8", "11"], "B", "Subtract 5 from both sides to get 2x = 12, then divide by 2: x = 6.", "Dividing 17 by 2 before subtracting 5."],
  ["mathematics", "Logarithms", "Evaluate $\\log_{2} 32$.", ["3", "4", "5", "6"], "C", "$2^5 = 32$, so $\\log_2 32 = 5$.", "Confusing the base with the exponent."],
  ["mathematics", "Coordinate Geometry", "Find the gradient of the line $y = 3x - 7$.", ["-7", "3", "7", "1/3"], "B", "In y = mx + c the gradient is m, the coefficient of x, which is 3.", "Reading the intercept (-7) as the gradient."],
  ["physics", "Mechanics", "The SI unit of force is the", ["Joule", "Newton", "Watt", "Pascal"], "B", "Force = mass × acceleration, measured in kg·m/s², named the newton.", "Mixing up force (N) with energy (J)."],
  ["physics", "Kinematics", "A car accelerates uniformly from rest to 20 m/s in 5 s. Its acceleration is", ["2 m/s²", "4 m/s²", "5 m/s²", "100 m/s²"], "B", "a = (v − u)/t = (20 − 0)/5 = 4 m/s².", "Multiplying speed by time instead of dividing."],
  ["physics", "Waves and Optics", "Which colour of visible light has the longest wavelength?", ["Violet", "Green", "Red", "Blue"], "C", "Red sits at the long-wavelength end (about 700 nm) of the visible spectrum.", "Assuming violet, because it is first in some colour lists."],
  ["chemistry", "Atomic Structure", "How many electrons are in the outermost shell of chlorine (atomic number 17)?", ["5", "7", "8", "17"], "B", "Chlorine is 2,8,7, so it has seven valence electrons.", "Giving the atomic number instead of the outer-shell count."],
  ["chemistry", "Acids, Bases and Salts", "The pH of a neutral solution at 25°C is", ["0", "7", "10", "14"], "B", "At 25°C pure water has equal H⁺ and OH⁻ concentrations, giving pH 7.", "Thinking neutral means pH 0."],
  ["chemistry", "Reactions of Metals", "Which gas is produced when dilute HCl reacts with zinc?", ["Oxygen", "Chlorine", "Hydrogen", "Carbon dioxide"], "C", "Zn + 2HCl → ZnCl₂ + H₂. Metals above hydrogen displace it from acids.", "Choosing chlorine because HCl contains it."],
  ["biology", "Cell Biology", "The powerhouse of the cell is the", ["Nucleus", "Ribosome", "Mitochondrion", "Golgi body"], "C", "Mitochondria release energy from glucose during aerobic respiration.", "Confusing the nucleus (control centre) with the energy producer."],
  ["biology", "Human Physiology", "Which blood group is the universal donor?", ["A", "B", "AB", "O"], "D", "Group O red cells carry no A or B antigens, so most recipients do not react.", "Mixing up universal donor (O) and universal recipient (AB)."],
  ["biology", "Nutrition in Plants", "Photosynthesis takes place mainly in the", ["Root hairs", "Xylem", "Chloroplasts", "Phloem"], "C", "Chloroplasts contain chlorophyll, which traps light energy.", "Choosing phloem, which only transports sugars."],
  ["economics", "Basic Concepts", "Opportunity cost is best defined as", ["The value of the next best alternative forgone", "Total money spent", "The price of a good", "Cost of production"], "A", "Scarcity forces choice, and the cost of a choice is the best option given up.", "Treating it as the money price."],
  ["economics", "Demand and Supply", "Other things equal, a rise in price lowers quantity demanded. This is the law of", ["Supply", "Demand", "Diminishing returns", "Variable proportions"], "B", "That inverse price–quantity relationship is the law of demand.", "Choosing supply, which has a positive relationship."],
  ["economics", "Money and Banking", "Which is NOT a function of money?", ["Medium of exchange", "Store of value", "Unit of account", "Source of national debt"], "D", "Money exchanges goods, stores value and measures worth. National debt is not a function.", "Overlooking the word NOT."],
  ["government", "Nigerian Constitutional Development", "Nigeria became a republic in", ["1960", "1963", "1966", "1979"], "B", "Independence came in 1960; the republican constitution took effect on 1 October 1963.", "Confusing independence (1960) with republic status."],
  ["government", "Basic Concepts", "The doctrine of separation of powers was propounded by", ["Karl Marx", "Montesquieu", "Plato", "Rousseau"], "B", "Montesquieu argued in The Spirit of the Laws that power should be divided among branches.", "Crediting Rousseau, who wrote on the social contract."],
  ["government", "Organs of Government", "Which organ of government interprets the law?", ["Legislature", "Executive", "Judiciary", "Civil service"], "C", "Courts interpret laws and settle disputes.", "Mixing up making laws (legislature) and interpreting them."],
  ["literature", "Poetry", "A poem of fourteen lines is a", ["Ode", "Sonnet", "Elegy", "Ballad"], "B", "A sonnet has 14 lines, typically in iambic pentameter.", "Calling any lyrical poem an ode."],
  ["literature", "Literary Devices", "Repetition of consonant sounds at the beginning of neighbouring words is", ["Assonance", "Alliteration", "Onomatopoeia", "Irony"], "B", "Alliteration repeats initial consonant sounds, as in 'big blue boat'.", "Choosing assonance, which repeats vowel sounds."],
  ["literature", "Drama", "The protagonist of a play is the", ["Villain", "Main character", "Narrator", "Chorus"], "B", "The protagonist is the central character whose fortunes drive the plot.", "Equating protagonist with hero or villain."],
];

const toQ = (r: Row, i: number, n: number, year?: number): Question => ({
  id: `mock-${BANK.indexOf(r)}${n ? "~" + n : ""}`,
  subject: r[0], topic: r[1], question: r[2],
  options: { A: r[3][0], B: r[3][1], C: r[3][2], D: r[3][3] },
  answer: r[4], difficulty: ["easy", "medium", "hard"][i % 3], year,
});

export function mockQuestions(p: { subject: string; topic?: string; year?: string; limit: number }): Question[] {
  let rows = BANK.filter((r) => r[0] === p.subject);
  const byTopic = p.topic ? rows.filter((r) => r[1].toLowerCase().includes(p.topic!.toLowerCase())) : [];
  if (byTopic.length) rows = byTopic;
  if (!rows.length) rows = BANK.filter((r) => r[0] === "english");
  const count = Math.min(p.limit, 15); // demo data cycles; real API returns the full count
  return Array.from({ length: count }, (_, i) => toQ(rows[i % rows.length], i, Math.floor(i / rows.length), p.year ? Number(p.year) : undefined));
}

export function mockExplain(id: string): Explanation | null {
  const r = BANK[Number(id.replace("mock-", "").split("~")[0])];
  if (!r) return null;
  const related = BANK.filter((x) => x[0] === r[0] && x[1] !== r[1]).map((x) => x[1]).slice(0, 2);
  return { explanation: r[5], commonMistake: r[6], relatedTopics: [r[1], ...related] };
}
