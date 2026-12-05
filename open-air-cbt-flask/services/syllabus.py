"""
The subject registry: the ONE place that says which subjects the app teaches and what each exam covers.

Everything else (the quota, the weakness tracker, the question builder, the screens in the browser) reads from here.
To add a subject, add one entry to SUBJECTS below. Nothing else needs a list of subjects.

Each subject has topics taken from the JAMB UTME / WAEC syllabus outlines. For every topic:
  weight   how many questions out of 100 the topic should get in a full paper (the paper is scaled to 40 or 60 questions).
           THESE WEIGHTS ARE ESTIMATES built from the size of each syllabus area. JAMB does not publish a count per topic,
           so change a number here if you learn the real spread. Only the proportions matter.
  pattern  words that identify a question of this topic (used when a question arrives without a usable topic).
           It must be written so that it works in both Python and JavaScript.
  hint     what the AI should write when the real question bank has too few questions for this topic.
  ai       False = never let the AI write questions for this topic (facts that must come from real past questions).
  aliases  other names for the same topic (ALOC's names, WAEC's names, and the names older versions of this app saved).
"""
import re

PASSAGE_QUESTIONS = 5          # when the AI writes a reading passage, it writes this many questions about it


def T(label, weight, pattern, hint, ai=True, aliases=(), rank=None, passage=False):
    return {"label": label, "weight": weight, "pattern": pattern, "hint": hint, "ai": ai, "aliases": list(aliases),
            "rank": rank, "passage": passage}


SUBJECTS = [
    {"slug": "english", "label": "Use of English", "names": ["use of english", "english", "english language"], "jamb": 60, "ordered": True,
     "aloc": ["english", "english-language", "use-of-english", "use of english"],
     "topics": [
         T("Comprehension", 25, r"\b(passage|according to the (writer|author)|the (writer|author)|paragraph|cloze)\b",
           "A reading passage of 90 to 130 words, then questions on its main idea, details, inference, the writer's tone and the meaning of words as used in the passage.",
           aliases=["reading comprehension", "cloze", "passage"], rank=1, passage=True),
         T("Vocabulary and Idioms", 25, r"\b(opposite in meaning|nearest in meaning|closest in meaning|synonym|antonym|idiom|same meaning|similar in meaning|as used|underlined word|word in capital|phrase|the (word|expression)|means?|meaning)\b",
           "Synonyms and antonyms of a word in capital letters inside a sentence, idioms and figurative expressions, and words nearest in meaning.",
           aliases=["lexis", "lexis and structure", "vocabulary", "idioms", "synonyms", "antonyms"], rank=2),
         T("Grammar and Structure", 28, r"\b(concord|agree|tense|sentence|clause|preposition|pronoun|article|conjunction|punctuat|plural|verb|adjective|adverb|neither|either|each of)\b|_{2,}",
           "Sentences with a blank testing concord, tenses, prepositions, pronouns, articles, conjunctions, word forms and sentence structure.",
           aliases=["grammar", "structure", "grammar: concord", "concord", "sentence structure"], rank=4),
         T("Oral Forms", 14, r"\b(rhymes?|stress(ed)?|vowel|consonant|pronunciation|phonetic|sounds? (the )?same|emphasi[sz]ed|diphthong|syllable|homophone|intonation)\b",
           "Questions on vowel and consonant sounds, rhymes, word stress and emphatic stress. Use plain text, with capital letters to show stress, and well-known words only.",
           aliases=["oral english", "oral", "phonetics", "sounds"], rank=0),
         T("Summary and Sentence Interpretation", 8, r"\b(summar|main point|best (expresses|summari[sz]es)|implies|it can be inferred)\b",
           "What a sentence means or implies, and which option best summarises a given sentence.",
           aliases=["summary", "sentence interpretation", "interpretation"], rank=3),
     ]},
    {"slug": "mathematics", "label": "Mathematics", "names": ["mathematics", "maths", "general mathematics"], "jamb": 40, "ordered": False,
     "aloc": ["mathematics", "maths", "math", "general-mathematics"],
     "topics": [
         T("Number and Numeration", 15, r"\b(base [0-9]+|number bases?|fractions?|decimals?|percentage|ratio|proportion|rate|profit|loss|interest|approximat|significant figures|simple interest|compound)\b",
           "Number bases, fractions, decimals, approximation, percentages, ratio and proportion, profit and loss, simple interest.",
           aliases=["number", "numeration", "number bases", "fractions", "percentages", "ratio and proportion"], rank=7),
         T("Indices, Logarithms and Surds", 10, r"\b(logarithm|antilog|surds?|indices|index|rationali[sz]e)\b|\blog\b|\\log|\\sqrt",
           "Laws of indices, logarithms to base 10 and other bases, surds and rationalising the denominator.",
           aliases=["logarithms", "indices", "surds", "logs"], rank=1),
         T("Sets", 5, r"\b(sets?|venn|union|intersection|universal set|subsets?|complement)\b",
           "Set notation, union and intersection, Venn diagram problems with two or three sets.", aliases=["set theory"], rank=2),
         T("Algebra", 25, r"\b(solve|simplify|expand|factori[sz]e|equation|inequalit|quadratic|polynomial|roots?|variation|expression|matrix|matrices|determinant|binary operation|make .* the subject|simultaneous)\b",
           "Linear and quadratic equations, simultaneous equations, inequalities, variation, factorisation, change of subject, matrices and binary operations.",
           aliases=["algebraic processes", "equations", "polynomials", "variation", "matrices"], rank=8),
         T("Sequences and Series", 5, r"\b(sequence|series|progression|arithmetic|geometric|common difference|common ratio|nth term|[0-9]+(st|nd|rd|th) term)\b|\b[ag]\.p\b",
           "Arithmetic and geometric progressions: nth term and sum of terms.", aliases=["progressions", "a.p.", "g.p."], rank=3),
         T("Geometry and Mensuration", 12, r"\b(area|perimeter|volume|circumference|radius|surface|cylinder|cone|sphere|angle|triangle|polygon|circle|chord|tangent|arc|sector|locus|loci|longitude|latitude)\b",
           "Angles and polygons, circle theorems, areas and volumes of solids, arcs and sectors, loci.",
           aliases=["geometry", "mensuration", "plane geometry", "euclidean geometry"], rank=9),
         T("Coordinate Geometry", 5, r"\b(gradient|slope|midpoint|coordinates?|straight line|distance between)\b|y\s*=",
           "Gradient, midpoint and distance between two points, and the equation of a straight line.",
           aliases=["coordinate geometry of straight lines", "straight lines"], rank=5),
         T("Trigonometry", 8, r"\b(sin|cos|tan|bearing|elevation|depression|trigonometric|sine rule|cosine rule)\b|\\sin|\\cos|\\tan",
           "Sine, cosine and tangent, bearings, angles of elevation and depression, sine and cosine rules.", aliases=["trig", "trigonometric ratios"], rank=4),
         T("Calculus", 8, r"\b(differentiate|derivative|integrate|integral|rate of change|maximum|minimum|gradient of the curve|d[xy]/d[xy]|limit)\b",
           "Differentiation and integration of simple functions, gradients of curves, maxima and minima, area under a curve.",
           aliases=["differentiation", "integration", "introductory calculus"], rank=0),
         T("Statistics and Probability", 7, r"\b(mean|median|mode|frequency|histogram|probability|standard deviation|variance|range|data|permutation|combination|ogive|pie chart|bar chart)\b",
           "Mean, median and mode, frequency tables and charts, standard deviation, permutations, combinations and probability.",
           aliases=["statistics", "probability", "statistics and probability"], rank=6),
     ]},
    {"slug": "physics", "label": "Physics", "names": ["physics"], "jamb": 40, "ordered": False, "aloc": ["physics"],
     "topics": [
         T("Measurements, Units and Vectors", 7, r"\b(unit|dimension|vernier|micrometer|scalar|vector|resultant|measurement|significant figures|derived quantity)\b",
           "SI units, derived units and dimensions, instruments and their readings, scalar and vector quantities.", aliases=["measurement and units", "scalars and vectors"], rank=1),
         T("Motion and Newton's Laws", 15, r"\b(velocity|acceleration|speed|displacement|uniform|projectile|distance-time|newton'?s? (first|second|third)|momentum|impulse|circular motion|simple harmonic|centripetal|free fall)\b",
           "Speed, velocity and acceleration, equations of motion, Newton's laws, momentum, projectiles, circular motion and simple harmonic motion.",
           aliases=["motion", "kinematics", "dynamics", "mechanics"], rank=2),
         T("Work, Energy, Power and Machines", 12, r"\b(work done|energy|power|machine|lever|pulley|inclined plane|efficiency|velocity ratio|mechanical advantage|kinetic|potential)\b",
           "Work, kinetic and potential energy, power, simple machines, efficiency.", aliases=["work energy and power", "simple machines"], rank=5),
         T("Pressure, Elasticity and Fluids", 8, r"\b(pressure|density|elastic|hooke|young'?s modulus|archimedes|upthrust|buoyancy|viscosity|barometer|manometer|friction)\b",
           "Pressure in liquids, density and upthrust, Hooke's law and elasticity, friction, viscosity.", aliases=["elasticity", "fluids", "liquids at rest"], rank=6),
         T("Heat and Gas Laws", 14, r"\b(heat|temperature|thermal|specific heat|latent|expansion|thermometer|boyle|charles|pressure law|gas law|humidity|evaporation|conduction|convection|radiation)\b",
           "Temperature scales, expansion, specific and latent heat, gas laws, humidity and heat transfer.", aliases=["heat", "thermal physics", "gas laws"], rank=3),
         T("Waves and Sound", 9, r"\b(wave|wavelength|frequency|amplitude|sound|echo|resonance|pitch|loudness|beats|stationary wave|transverse|longitudinal)\b",
           "Wave properties, sound, echoes, resonance in pipes and strings.", aliases=["waves", "sound", "sound waves"], rank=4),
         T("Light and Optics", 9, r"\b(lens|mirror|refraction|reflection|light|optic|prism|focal length|real image|virtual image|spectrum|dispersion|critical angle|eye|camera|microscope|telescope)\b",
           "Reflection and refraction, lenses and mirrors, image formation, dispersion and optical instruments.", aliases=["light", "optics", "light waves"], rank=7),
         T("Electricity and Magnetism", 22, r"\b(current|voltage|resistor|resistance|circuit|ohm|charge|capacitor|electric|magnet|ammeter|voltmeter|emf|induction|transformer|generator|motor|fuse|cell|potential difference)\b",
           "Electric charge and fields, capacitors, current electricity, circuits, magnets, electromagnetic induction and a.c.",
           aliases=["electricity", "magnetism", "current electricity", "electrostatics"], rank=8),
         T("Modern Physics and Electronics", 4, r"\b(atom|nucleus|nuclear|radioactiv|half-life|photoelectric|x-ray|semiconductor|diode|transistor|fission|fusion|isotope|alpha|beta|gamma)\b",
           "Atomic models, radioactivity and half-life, the photoelectric effect, X-rays, semiconductors, diodes and transistors.",
           aliases=["atomic physics", "radioactivity", "electronics"], rank=0),
     ]},
    {"slug": "chemistry", "label": "Chemistry", "names": ["chemistry"], "jamb": 40, "ordered": False, "aloc": ["chemistry"],
     "topics": [
         T("Separation and Chemical Combination", 10, r"\b(separation|filtration|distillation|chromatography|crystalli[sz]ation|mixture|mole|molar mass|avogadro|stoichiometry|empirical formula|molecular formula|law of (conservation|definite|multiple)|dalton)\b",
           "Separating mixtures, purity, laws of chemical combination, the mole, empirical and molecular formulae, stoichiometry.", aliases=["separation of mixtures", "chemical combination", "mole concept"], rank=1),
         T("Atomic Structure and Bonding", 12, r"\b(electron|proton|neutron|atomic (number|mass)|isotope|shell|valence|nucleus|periodic|ionic|covalent|bond|electronegativity|orbital|group [ivx0-9]+|period [0-9])\b",
           "Atomic structure, electronic configuration, the periodic table, ionic, covalent, coordinate and metallic bonding.", aliases=["atomic structure", "chemical bonding", "periodic table", "bonding"], rank=2),
         T("Gases, Air and Water", 10, r"\b(gas laws?|ideal gas|boyle|charles|graham|diffusion|air|water|hard water|soft water|hardness|solubility|colloid|solution|pollution|ozone|greenhouse)\b",
           "Gas laws, air, hard and soft water, solubility, colloids and environmental pollution.", aliases=["gas laws", "air", "water", "solubility and solutions", "environmental pollution"], rank=7),
         T("Acids, Bases and Salts", 12, r"\b(acid|base|\bph\b|salt|alkali|neutrali[sz]ation|indicator|titration|buffer|hydrolysis)\b",
           "Properties of acids, bases and salts, pH, indicators, titration calculations and salt preparation.", aliases=["acids bases and salts", "acid base"], rank=3),
         T("Redox and Electrolysis", 10, r"\b(oxidation|reduction|redox|oxidi[sz]ing agent|reducing agent|electrolysis|electrode|anode|cathode|electrolyte|faraday|cell|corrosion|rusting)\b",
           "Oxidation numbers, oxidising and reducing agents, electrolysis, Faraday's laws, electrochemical cells and corrosion.", aliases=["redox reactions", "electrolysis", "electrochemistry"], rank=4),
         T("Energy, Rates and Equilibrium", 10, r"\b(enthalpy|exothermic|endothermic|heat of|entropy|rate of reaction|catalyst|activation energy|equilibrium|le chatelier|collision theory)\b",
           "Energy changes in reactions, rates of reaction, catalysts, chemical equilibrium and Le Chatelier's principle.", aliases=["energy changes", "rates of reaction", "chemical equilibrium", "chemical kinetics"], rank=5),
         T("Non-metals and their Compounds", 8, r"\b(hydrogen|oxygen|nitrogen|sulphur|sulfur|chlorine|halogen|carbon dioxide|carbon monoxide|ammonia|nitric acid|sulphuric acid|hydrogen chloride|noble gas)\b",
           "Preparation, properties and uses of hydrogen, oxygen, nitrogen, sulphur, the halogens, carbon and their compounds.", aliases=["non-metals", "non metals"], rank=8),
         T("Metals and their Compounds", 8, r"\b(metal|zinc|magnesium|iron|copper|sodium|potassium|calcium|aluminium|aluminum|reactivity series|alloy|ore|extraction|smelting|brass|bronze|steel)\b",
           "The reactivity series, extraction of metals, sodium, calcium, aluminium, iron, copper, alloys.", aliases=["metals", "reactions of metals"], rank=9),
         T("Organic Chemistry", 17, r"\b(alkane|alkene|alkyne|alkanol|alkanoic|alkanal|alkanone|ethanol|organic|hydrocarbon|polymer|benzene|methane|ethane|ethene|ester|petroleum|soap|detergent|carbohydrate|protein|fat|oil|isomer|homologous|functional group)\b",
           "Hydrocarbons, petroleum, alkanols, alkanoic acids, esters, fats and soaps, carbohydrates, proteins and polymers.", aliases=["organic compounds", "hydrocarbons"], rank=0),
         T("Chemistry and Industry", 3, r"\b(industry|industrial|haber|contact process|ostwald|solvay|biotechnology|fertili[sz]er|cement|glass|ceramic|fine chemical|heavy chemical)\b",
           "Fine and heavy chemicals, industrial processes and biotechnology.", aliases=["industrial chemistry", "chemistry and industry"], rank=6),
     ]},
    {"slug": "biology", "label": "Biology", "names": ["biology"], "jamb": 40, "ordered": False, "aloc": ["biology"],
     "topics": [
         T("Cell Structure and Organisation", 10, r"\b(cell|nucleus|mitochondri|ribosome|membrane|osmosis|diffusion|organelle|tissue|organ system|cytoplasm|vacuole|mitosis|meiosis)\b",
           "Cell structure and function, tissues and organs, osmosis, diffusion and active transport.", aliases=["cell biology", "cells", "living things and cells"], rank=3),
         T("Variety of Organisms", 14, r"\b(classification|kingdom|phylum|class|species|bacteria|virus|fung(us|i)|algae|moss|fern|arthropod|insect|mammal|vertebrate|invertebrate|monera|protista|adaptation|taxonomy)\b",
           "Classification, the kingdoms, features of viruses, bacteria, fungi, plants and animal groups, adaptations.", aliases=["classification of organisms", "diversity of organisms", "variety of living organisms"], rank=4),
         T("Nutrition and Transport", 15, r"\b(photosynthesis|chlorophyll|chloroplast|transpiration|stomata|mineral salts?|digest|enzyme|balanced diet|vitamin|saliva|stomach|intestine|xylem|phloem|blood|heart|artery|vein|circulat|lymph)\b",
           "Plant and animal nutrition, digestion and enzymes, photosynthesis, transport in plants and the circulatory system.",
           aliases=["nutrition", "nutrition in plants", "transport", "human physiology", "photosynthesis"], rank=1),
         T("Respiration and Excretion", 12, r"\b(respirat|lungs?|gaseous exchange|aerobic|anaerobic|fermentation|breathing|excret|kidney|nephron|urine|sweat|liver|homeostasis|osmoregulation)\b",
           "Aerobic and anaerobic respiration, gaseous exchange, excretion in plants and mammals, homeostasis.", aliases=["respiration", "excretion", "gaseous exchange"], rank=2),
         T("Reproduction and Growth", 10, r"\b(reproduc|fertili[sz]ation|pollination|seed|germination|gamete|zygote|embryo|placenta|menstrua|sperm|ovum|asexual|binary fission|budding|growth|metamorphosis)\b",
           "Asexual and sexual reproduction in plants and animals, pollination, germination, growth and life cycles.", aliases=["reproduction", "growth", "sexual reproduction"], rank=6),
         T("Coordination, Support and Movement", 10, r"\b(nervous|brain|neuron|reflex|hormone|endocrine|sense organ|eye|ear|skeleton|bone|muscle|joint|tropism|support|movement|auxin|insulin)\b",
           "The nervous and endocrine systems, sense organs, tropisms, skeleton, muscles and movement.", aliases=["coordination", "support and movement", "nervous system"], rank=5),
         T("Ecology", 17, r"\b(ecosystem|habitat|food chain|food web|population|predator|environment|biome|pollution|community|symbiosis|parasit|commensal|nitrogen cycle|carbon cycle|conservation|soil|abiotic|biotic|ecological)\b",
           "Ecosystems, food chains and webs, nutrient cycles, symbiosis, populations, soil, habitats, conservation and Nigerian biomes.", aliases=["ecology and environment", "environment"], rank=7),
         T("Genetics and Evolution", 12, r"\b(gene|allele|chromosome|dna|heredity|mendel|dominant|recessive|genotype|phenotype|variation|mutation|evolution|darwin|lamarck|natural selection|fossil|sex determination|blood group)\b",
           "Heredity, Mendel's laws, DNA and chromosomes, variation and mutation, theories of evolution and the evidence for them.",
           aliases=["genetics", "heredity", "evolution", "heredity and variation"], rank=0),
     ]},
    {"slug": "economics", "label": "Economics", "names": ["economics"], "jamb": 40, "ordered": False, "aloc": ["economics"],
     "topics": [
         T("Basic Concepts and Economic Systems", 12, r"\b(opportunity cost|scarcity|choice|wants|economic system|production possibility|capitalis|socialis|mixed economy|factors? of production|scale of preference|economics is)\b",
           "Scarcity, choice and opportunity cost, the production possibility curve, economic systems and the factors of production.", aliases=["basic concepts", "economic systems", "introduction to economics"], rank=3),
         T("Demand and Supply", 17, r"\b(demand\w*|suppl(y|ied|ies)|equilibrium|elastic\w*|inelastic|price mechanism|substitutes?|complements?|consumer surplus|utility)\b",
           "Demand and supply, equilibrium price, elasticity, consumer behaviour and utility.", aliases=["demand", "supply", "price determination"], rank=1),
         T("Production, Costs and Markets", 17, r"\b(production|cost|revenue|profit maximi[sz]|monopoly|perfect competition|oligopoly|firm|division of labour|returns to scale|diminishing returns|market structure|partnership|sole proprietor|company|cooperative)\b",
           "Production, costs and revenue, market structures, firms and business organisations.", aliases=["theory of production", "cost and revenue", "market structures", "business organisations"], rank=5),
         T("National Income and Macroeconomics", 10, r"\b(national income|gdp|gnp|circular flow|multiplier|unemployment|economic growth|aggregate|per capita)\b",
           "National income measurement, the circular flow, unemployment and economic growth.", aliases=["national income", "macroeconomics"], rank=2),
         T("Money, Banking and Inflation", 12, r"\b(money|bank|inflation|interest rate|central bank|credit|currency|deflation|monetary|commercial bank|capital market|stock exchange)\b",
           "Functions of money, banks and the central bank, monetary policy, inflation and financial markets.", aliases=["money and banking", "financial institutions", "inflation"], rank=4),
         T("Public Finance", 10, r"\b(tax|budget|revenue allocation|government spending|public debt|expenditure|deficit|fiscal|progressive|regressive|vat|subsidy)\b",
           "Taxation, government budgets, public debt and fiscal policy.", aliases=["public finance and taxation", "taxation"], rank=0),
         T("Development, Agriculture and Industry in Nigeria", 14, r"\b(agricultur|industriali[sz]ation|nigeria|oil|nnpc|development|population|labour|natural resources|import substitution|poverty|cash crop)\b",
           "Economic development and planning, Nigerian agriculture and industry, population and labour, natural resources.",
           aliases=["agriculture", "industry", "population", "economic development", "nigerian economy"], rank=6),
         T("International Trade and Organisations", 8, r"\b(international trade|comparative advantage|balance of payments|exchange rate|tariff|ecowas|opec|imf|world bank|wto|afdb|customs union|trade balance)\b",
           "Comparative advantage, balance of payments, exchange rates and international economic organisations.",
           aliases=["international trade", "economic integration", "international organisations"], rank=7),
     ]},
    {"slug": "government", "label": "Government", "names": ["government"], "jamb": 40, "ordered": False, "aloc": ["government"],
     "topics": [
         T("Basic Concepts of Government", 15, r"\b(democracy|sovereignty|state|power|authority|legitimacy|ideology|separation of powers|rule of law|nation|social contract|political culture|government is)\b",
           "Power, authority, legitimacy, sovereignty, democracy, the state, the rule of law and the separation of powers.", aliases=["basic concepts", "concepts of government", "political concepts"], rank=3),
         T("Forms and Structures of Government", 15, r"\b(unitary|federal|confederal|presidential|parliamentary|monarchy|republic|oligarchy|totalitarian|dictatorship|bicameral|unicameral|cabinet system)\b",
           "Unitary, federal and confederal states, presidential and parliamentary systems, monarchy, republic and dictatorship.", aliases=["forms of government", "federalism", "systems of government"], rank=2),
         T("Organs of Government", 15, r"\b(legislature|executive|judiciary|parliament|president|courts?|senate|cabinet|speaker|law-making|judicial review|bill|veto|organs? of government|arms? of government)\b",
           "The legislature, the executive and the judiciary: composition, powers and functions.", aliases=["arms of government", "legislature", "executive", "judiciary"], rank=1),
         T("Constitutions and Democratic Principles", 10, r"\b(constitution|constitutional|fundamental human rights|written|unwritten|rigid|flexible|bill of rights|amendment)\b",
           "Types and sources of constitutions, constitutionalism and principles of democratic government.", aliases=["constitutions", "constitutionalism"], rank=4),
         T("Citizenship, Elections, Parties and Pressure Groups", 15, r"\b(citizen|election|electoral|inec|franchise|suffrage|political part(y|ies)|pressure group|public opinion|voting|campaign|manifesto|mass media)\b",
           "Citizenship, elections and electoral systems, political parties, pressure groups and public opinion.",
           aliases=["citizenship", "elections", "political parties", "pressure groups"], rank=5),
         T("Pre-colonial and Colonial Rule in Nigeria", 8, r"\b(emirate|caliphate|sokoto|hausa|igbo|yoruba|tiv|oyo|benin|indirect rule|lugard|colonial administration|native authority|pre-colonial|amalgamation|british rule|royal niger)\b",
           "Pre-colonial political systems (Hausa-Fulani, Yoruba, Igbo), British colonial administration and indirect rule.",
           aliases=["pre-colonial administration", "colonial administration", "colonial rule"], rank=6),
         T("Constitutional Development and Nigerian Republics", 14, r"\b(richards|macpherson|lyttleton|clifford|independence|became a republic|republican constitution|1946|1951|1954|1960|1963|1979|1989|1999|first republic|second republic|military|coup|nationalis|civil war|decree|supreme military council)\b",
           "Nigerian constitutions from 1922 to 1999, nationalism, independence, the republics and military rule.",
           aliases=["nigerian constitutional development", "constitutional development", "military rule", "nationalism"], rank=0),
         T("Public Service, Local Government and Foreign Policy", 8, r"\b(civil service|public corporation|local government|foreign policy|united nations|commonwealth|african union|ecowas|opec|non-aligned|nepad|public administration|diplomacy)\b",
           "The civil service, public corporations, local government, Nigeria's foreign policy and international organisations.",
           aliases=["civil service", "local government", "foreign policy", "international organisations", "public administration"], rank=7),
     ]},
    {"slug": "literature", "label": "Literature in English", "names": ["literature in english", "literature", "english literature"], "jamb": 40, "ordered": False,
     "aloc": ["literature-in-english", "literature in english", "literature", "english-literature"],
     "topics": [
         T("Literary Terms and Devices", 20, r"\b(alliteration|assonance|metaphor|simile|irony|personification|hyperbole|imagery|symbolism|onomatopoeia|figure of speech|oxymoron|paradox|pun|satire|tone|mood|theme|genre|foreshadowing|flashback|soliloquy|aside|repetition of|consonant sounds?|vowel sounds?|exaggeration|literary term)\b",
           "Literary terms and figures of speech: what each means and how to recognise it in a short quotation. Do not ask about any particular book.",
           aliases=["literary devices", "general literary principles", "literary principles", "figures of speech"], rank=0),
         T("Drama", 25, r"\b(play|drama|protagonist|act [ivx0-9]+|scene|tragedy|comedy|playwright|dialogue|stage|dramatic|antagonist|chorus|tragic hero|farce|masque)\b",
           "General knowledge of drama: kinds of play, parts of a play and stagecraft. Ask about a named text only if you are certain of the facts.", ai=False,
           aliases=["drama texts", "african drama", "non-african drama"], rank=2),
         T("Prose", 25, r"\b(novel|prose|narrator|chapter|short story|character|plot|setting|point of view|first-person|third-person|narrative|fiction|epistolary|picaresque)\b",
           "General knowledge of prose: narrative technique, point of view, characterisation, plot and setting. Ask about a named text only if you are certain of the facts.", ai=False,
           aliases=["prose texts", "novels", "african prose", "non-african prose"], rank=3),
         T("Poetry", 25, r"\b(poem|poet|stanza|sonnet|ode|elegy|ballad|verse|rhyme|rhythm|meter|metre|couplet|quatrain|lyric|free verse|refrain|blank verse)\b",
           "General knowledge of poetry: forms, stanzas, rhyme and rhythm, and short quoted lines to interpret. Ask about a named poem only if you are certain of the facts.", ai=False,
           aliases=["poetry texts", "african poetry", "non-african poetry"], rank=1),
         T("Literary Appreciation", 5, r"\b(unseen|passage above|extract|the poem above|the lines above|appreciation)\b",
           "A short original extract (prose or poem) followed by questions on its meaning, tone, devices and mood.", aliases=["unseen passages", "appreciation"], rank=4),
     ]},
]

# ---------------------------------------------------------------------------
# Lookups (everything below reads SUBJECTS; do not put subject names anywhere else)
# ---------------------------------------------------------------------------
_BY_SLUG = {s["slug"]: s for s in SUBJECTS}
SUBJECT_SLUGS = [s["slug"] for s in SUBJECTS]
LABELS = {s["slug"]: s["label"] for s in SUBJECTS}
LABEL_TO_SLUG = {name: s["slug"] for s in SUBJECTS for name in s["names"] + [s["label"].lower()]}
_RX = {}                                                      # compiled patterns, built on first use


def get(slug):
    return _BY_SLUG.get(slug)


def jamb_count(slug):
    spec = get(slug)
    return spec["jamb"] if spec else 40


def _words(text):
    return re.sub(r"[^a-z0-9 ]+", " ", str(text).lower()).split()


def _norm(text):
    return " ".join(_words(text))


def canonical_topic(slug, name):
    """Any spelling of a topic (ALOC's, WAEC's, an older version of this app's) -> our topic label, or None."""
    spec = get(slug)
    if not spec or not name:
        return None
    wanted = _norm(name)
    if not wanted:
        return None
    for topic in spec["topics"]:                              # exact match on the label or an alias
        if wanted == _norm(topic["label"]) or wanted in {_norm(a) for a in topic["aliases"]}:
            return topic["label"]
    for topic in spec["topics"]:                              # then: one contains the other
        for form in [topic["label"]] + topic["aliases"]:
            f = _norm(form)
            if len(f) >= 5 and (f in wanted or (len(wanted) >= 5 and wanted in f)):
                return topic["label"]
    return None


def _compiled(slug):
    if slug not in _RX:
        spec = get(slug)
        ordered = sorted(enumerate(spec["topics"]), key=lambda p: (p[1]["rank"] if p[1]["rank"] is not None else p[0]))
        _RX[slug] = [(t["label"], re.compile(t["pattern"], re.I)) for _, t in ordered]
    return _RX[slug]


def topic_of(slug, text):
    """The topic whose words appear in `text` (first rule in rank order wins), or None."""
    if not get(slug):
        return None
    for label, rx in _compiled(slug):
        if rx.search(text or ""):
            return label
    return None


def classify(slug, question):
    """The syllabus topic of one question (a dict in our standard shape), or None when we cannot tell."""
    spec = get(slug)
    if not spec:
        return None
    if question.get("passage"):
        for topic in spec["topics"]:
            if topic["passage"]:
                return topic["label"]
    found = canonical_topic(slug, question.get("topic"))
    if found:
        return found
    return topic_of(slug, question.get("question", ""))


def blueprint(slug, count):
    """{topic label: how many of `count` questions}, following the weights (largest remainder, so the total is exact)."""
    spec = get(slug)
    topics = spec["topics"]
    total = sum(t["weight"] for t in topics)
    raw = [(t["label"], count * t["weight"] / total) for t in topics]
    plan = {label: int(value) for label, value in raw}
    short = count - sum(plan.values())
    for label, value in sorted(raw, key=lambda p: p[1] - int(p[1]), reverse=True)[:short]:
        plan[label] += 1
    return plan


def topic_spec(slug, label):
    spec = get(slug)
    return next((t for t in spec["topics"] if t["label"] == label), None) if spec else None


def client_catalog():
    """What the browser needs: subject list, topic names, and the word patterns used to tag questions on the device."""
    return {
        "subjects": [{"slug": s["slug"], "label": s["label"], "jamb": s["jamb"], "topics": [t["label"] for t in s["topics"]]} for s in SUBJECTS],
        "rules": {s["slug"]: [[label, rx.pattern] for label, rx in _compiled(s["slug"])] for s in SUBJECTS},
        "aliases": {s["slug"]: {_norm(a): t["label"] for t in s["topics"] for a in t["aliases"] + [t["label"]]} for s in SUBJECTS},
        "passage": {s["slug"]: t["label"] for s in SUBJECTS for t in s["topics"] if t["passage"]},
    }
