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

    # ---------------- Phase 2 subjects ----------------
    # "aloc": [] means the real question bank (ALOC) has no past questions for the subject: every question is an AI practice question.
    # "exams": which exams the subject is in. "jamb": questions in a UTME paper (0 = not a UTME subject).
    # "lang": the language the AI must write the questions in (only for the Nigerian-language subjects and French).
    {"slug": "accounting", "label": "Principles of Accounts", "names": ["principles of accounts", "accounting", "financial accounting", "accounts"], "jamb": 40, "ordered": False,
     "aloc": ["accounting", "principles-of-accounts", "account", "financial-accounting"],
     "topics": [
         T("Nature and Principles of Accounting", 10, r"\b(book-?keeping|accounting concept|convention|going concern|prudence|consistency|accrual|double entry|users of accounting|duality)\b",
           "The nature and purpose of book-keeping and accounting, users of accounting information, accounting concepts and conventions, double entry.", aliases=["introduction", "accounting concepts"], rank=0),
         T("Source Documents and Books of Original Entry", 12, r"\b(invoice|credit note|debit note|receipt|voucher|journal|day book|sales day|purchases day|returns (inward|outward)|cash book|petty cash|imprest|discount)\b",
           "Source documents, the journal and day books, the cash book (two and three column), petty cash and the imprest system.", aliases=["books of original entry", "cash book", "petty cash"], rank=1),
         T("Ledger, Trial Balance and Errors", 14, r"\b(ledger|trial balance|suspense|error of (omission|commission|principle|original entry)|compensating|control account|bank reconciliation)\b",
           "Ledger accounts, the trial balance, correction of errors and suspense accounts, control accounts, bank reconciliation statements.", aliases=["trial balance", "correction of errors", "control accounts", "bank reconciliation"], rank=2),
         T("Final Accounts of a Sole Trader", 18, r"\b(trading account|profit and loss|income statement|balance sheet|financial position|gross profit|net profit|cost of (goods|sales)|stock|inventory|adjustment|prepayment|accrued|provision for (bad|doubtful))\b",
           "Trading, profit and loss accounts and balance sheets of a sole trader, with adjustments for prepayments, accruals, bad debts and provisions.", aliases=["final accounts", "sole trader", "income statement"], rank=3),
         T("Depreciation and Assets", 8, r"\b(depreciation|straight line|reducing balance|disposal|fixed asset|non-current asset|revaluation)\b",
           "Depreciation by the straight line and reducing balance methods, disposal of assets.", aliases=["depreciation"], rank=4),
         T("Partnership and Company Accounts", 16, r"\b(partner|partnership|appropriation|goodwill|admission|dissolution|company|shares?|debenture|dividend|share capital|reserves?)\b",
           "Partnership appropriation, capital and current accounts, goodwill, admission and dissolution; company accounts, shares, debentures and dividends.", aliases=["partnership", "company accounts", "joint venture"], rank=5),
         T("Incomplete Records, Clubs and Manufacturing", 14, r"\b(incomplete records|single entry|statement of affairs|receipts and payments|income and expenditure|club|society|not-for-profit|manufacturing account|prime cost|factory overhead)\b",
           "Incomplete records, accounts of clubs and societies (receipts and payments, income and expenditure), manufacturing accounts.", aliases=["incomplete records", "not for profit", "manufacturing accounts", "clubs and societies"], rank=6),
         T("Public Sector and Ratios", 8, r"\b(ratio|current ratio|acid test|mark-?up|margin|public sector|government accounting|consolidated revenue|treasury|warrant|ipsas)\b",
           "Interpretation of accounts with ratios, mark-up and margin, and the principles of public sector (government) accounting.", aliases=["ratio analysis", "public sector accounting", "government accounting"], rank=7),
     ]},
    {"slug": "commerce", "label": "Commerce", "names": ["commerce"], "jamb": 40, "ordered": False, "aloc": ["commerce"],
     "topics": [
         T("Introduction and Occupations", 8, r"\b(commerce is|occupation|industry|extractive|manufacturing|constructive|direct service|indirect service|production)\b",
           "The meaning and scope of commerce, occupations, and types of industry.", aliases=["introduction to commerce", "occupation", "production"], rank=0),
         T("Trade: Home and Foreign", 18, r"\b(retail|wholesal|middlem[ae]n|hawker|supermarket|chain store|department store|mail order|import|export|entrep[oô]t|balance of trade|foreign trade|customs|bill of lading|consular invoice)\b",
           "Home trade (retail and wholesale), foreign trade, import and export procedures and documents.", aliases=["home trade", "foreign trade", "retail trade", "wholesale trade"], rank=1),
         T("Aids to Trade", 22, r"\b(transport|warehous|insurance|insured|premium|indemnity|utmost good faith|subrogation|banking|advertis|communication|courier|containeri[sz]ation|cheque)\b",
           "Aids to trade: banking, insurance and its principles, transport, warehousing, communication and advertising.", aliases=["transport", "insurance", "warehousing", "advertising", "communication", "banking"], rank=2),
         T("Business Units and Finance", 16, r"\b(sole proprietor|partnership|limited liability|public (limited )?company|private company|co-?operative|merger|amalgamation|capital|share|debenture|stock exchange|capital market|money market)\b",
           "Forms of business organisation, sources of business finance, the stock exchange, money and capital markets.", aliases=["business organisations", "business units", "stock exchange", "capital market"], rank=3),
         T("Trade Documents and Means of Payment", 12, r"\b(invoice|pro-?forma|quotation|enquiry|order|credit note|debit note|statement of account|receipt|means of payment|postal order|money order|credit card|hire purchase|credit sale)\b",
           "Documents used in trade, means of payment, credit and hire purchase.", aliases=["documents", "credit", "hire purchase"], rank=4),
         T("Marketing and Consumer Protection", 10, r"\b(marketing|market research|branding|packaging|sales promotion|consumer protection|consumer|son\b|nafdac|cpc|standards organi[sz]ation)\b",
           "Marketing functions, branding and packaging, consumerism and consumer protection agencies in Nigeria.", aliases=["marketing", "consumerism", "consumer protection"], rank=5),
         T("Government, Business Environment and Technology", 14, r"\b(government|regulat|privati[sz]ation|commerciali[sz]ation|chamber of commerce|trade association|ecowas|e-?commerce|internet|electronic|computer|social responsibility)\b",
           "Government and business, privatisation and commercialisation, trade associations, regional groupings, e-commerce and computers in business.", aliases=["business environment", "e-commerce", "trade associations", "government and business"], rank=6),
     ]},
    {"slug": "crs", "label": "Christian Religious Studies", "names": ["christian religious studies", "crs", "crk", "christian religious knowledge", "c.r.k"], "jamb": 40, "ordered": False,
     "aloc": ["crk", "crs", "christian-religious-knowledge", "christian-religious-studies"],
     "topics": [
         T("Creation and the Patriarchs", 14, r"\b(creation|adam|eve|garden of eden|fall of man|cain|abel|noah|flood|abraham|isaac|jacob|esau|joseph|covenant|genesis)\b",
           "The Old Testament from creation to Joseph: creation, the fall, Noah, the call and covenant of Abraham, Isaac, Jacob and Joseph.", aliases=["creation", "patriarchs", "old testament"], rank=0),
         T("Moses, the Judges and the Kings", 18, r"\b(moses|exodus|passover|ten commandments|sinai|joshua|judges|deborah|gideon|samson|samuel|saul|david|solomon|rehoboam|jeroboam|ahab|elijah|elisha|josiah|king)\b",
           "Moses and the exodus, the covenant at Sinai, Joshua and the judges, the kings Saul, David and Solomon, the divided kingdom, Elijah and Elisha.", aliases=["leadership", "kings of israel", "judges"], rank=1),
         T("The Prophets", 12, r"\b(prophet|amos|hosea|isaiah|jeremiah|ezekiel|micah|jonah|exile|social justice|true religion|nehemiah|ezra|restoration)\b",
           "The prophets (Amos, Hosea, Isaiah, Jeremiah, Ezekiel) on social justice, true religion and the exile and return.", aliases=["prophets"], rank=2),
         T("Life and Ministry of Jesus", 24, r"\b(jesus|christ|birth of|baptism|temptation|disciples|parable|miracle|sermon on the mount|beatitudes|transfiguration|triumphal entry|last supper|lord'?s supper|crucifixion|resurrection|ascension|gospel|matthew|mark|luke|john)\b",
           "The life of Jesus in the Synoptic Gospels and John: birth, baptism, temptation, the call of the disciples, parables, miracles, teaching, death, resurrection and ascension.", aliases=["synoptic gospels", "life of jesus", "gospels", "parables", "miracles"], rank=3),
         T("The Early Church", 16, r"\b(pentecost|holy spirit|apostles|peter|stephen|philip|paul|saul of tarsus|missionary journey|council of jerusalem|acts of the apostles|early church|barnabas)\b",
           "The early church in Acts: Pentecost, the apostles, Stephen, Philip, the conversion and missionary journeys of Paul, the Council of Jerusalem.", aliases=["acts of the apostles", "early church"], rank=4),
         T("Teachings of the Epistles", 16, r"\b(epistle|romans|corinthians|galatians|thessalonians|james|peter|faith|works|justification|love|spiritual gifts|second coming|christian living|grace|forgiveness|humility)\b",
           "Selected teachings in the Epistles: justification by faith, love, spiritual gifts, Christian living, the second coming.", aliases=["epistles", "pauline epistles"], rank=5),
     ]},
    {"slug": "irs", "label": "Islamic Religious Studies", "names": ["islamic religious studies", "irs", "irk", "islamic studies", "islamic religious knowledge", "i.r.k"], "jamb": 40, "ordered": False,
     "aloc": ["irk", "irs", "islamic-religious-knowledge", "islamic-studies"],
     "topics": [
         T("The Qur'an", 20, r"\b(qur'?an|surah?|ayah|revelation|wahy|compilation|tafsir|al-?fatihah|makkan|madinan|juz)\b",
           "Revelation and compilation of the Qur'an, its preservation and the teachings of selected surahs.", aliases=["quran", "the holy quran", "revelation"], rank=0),
         T("Hadith", 14, r"\b(hadith|sunnah|isnad|matn|bukhari|muslim|nawawi|forty hadith|sahih|da'?if)\b",
           "Hadith: its meaning, collection, classification and the teachings of selected hadith (An-Nawawi).", aliases=["hadith", "sunnah"], rank=1),
         T("Tawhid and Fiqh", 22, r"\b(tawhid|shirk|iman|articles of faith|pillars of islam|salat|zakat|sawm|hajj|fiqh|taharah|ablution|wudu|halal|haram|jihad|nikah|marriage|divorce|inheritance)\b",
           "Tawhid and the articles of faith, the pillars of Islam (salat, zakat, sawm, hajj), purification, marriage, divorce and inheritance.", aliases=["tawhid", "fiqh", "pillars of islam", "islamic law", "ibadat"], rank=2),
         T("Islamic Moral and Social System", 14, r"\b(akhlaq|moral|honesty|truthful|justice|kindness|parents|neighbou?r|islamic society|riba|interest|trade in islam|economic system)\b",
           "Islamic moral teachings and the social, political and economic systems in Islam.", aliases=["akhlaq", "moral teachings", "islamic economic system", "islamic political system"], rank=3),
         T("Sirah and History of Islam", 20, r"\b(prophet muhammad|sirah|hijrah|makkah|madinah|badr|uhud|khandaq|hudaybiyyah|caliph|abubakar|abu bakr|umar|uthman|ali|rightly guided|khalifa)\b",
           "The life of Prophet Muhammad (SAW), the hijrah and the battles, and the rightly guided caliphs.", aliases=["sirah", "history of islam", "life of the prophet", "caliphs"], rank=4),
         T("Islam in West Africa and Nigeria", 10, r"\b(west africa|nigeria|uthman dan fodio|sokoto|jihad of|kanem|borno|mali|songhai|ghana empire|mosque|islamic schools?|tijjaniyya|qadiriyya)\b",
           "The spread of Islam in West Africa and Nigeria, the Sokoto jihad and Muslim scholars and organisations.", aliases=["islam in west africa", "islam in nigeria"], rank=5),
     ]},
    {"slug": "geography", "label": "Geography", "names": ["geography"], "jamb": 40, "ordered": False, "aloc": ["geography"],
     "topics": [
         T("Practical Geography and Maps", 16, r"\b(map|scale|contour|grid reference|bearing|cross section|gradient|representative fraction|topographic|statistical map|survey|chain survey|gis|remote sensing)\b",
           "Map reading and scales, contours and relief, bearings and grid references, statistical maps, simple surveying and GIS.", aliases=["map reading", "practical geography", "maps"], rank=0),
         T("The Earth and Its Rocks", 14, r"\b(solar system|planet|rotation|revolution|latitude|longitude|time zone|eclipse|rock|igneous|sedimentary|metamorphic|earthquake|volcan|fold|fault|plate)\b",
           "The earth in the solar system, rotation and revolution, latitude, longitude and time, rocks, earth movements and volcanoes.", aliases=["the earth", "rocks", "earth movements"], rank=1),
         T("Landforms and Processes", 14, r"\b(erosion|weathering|river|meander|delta|valley|glacier|desert|wind|coast|wave|landform|denudation|karst|limestone)\b",
           "Weathering and mass movement, landforms made by rivers, wind, waves, glaciers and underground water.", aliases=["landforms", "geomorphology", "denudation"], rank=2),
         T("Weather, Climate and Vegetation", 18, r"\b(weather|climate|rainfall|temperature|humidity|pressure|wind|air mass|itcz|harmattan|vegetation|savanna|rain ?forest|biome|soil|koppen|isohyet|isotherm)\b",
           "Elements of weather and climate, climate types, the ITCZ, natural vegetation and soils.", aliases=["climate", "weather", "vegetation", "soils"], rank=3),
         T("Human and Economic Geography", 18, r"\b(population|migration|settlement|urban|rural|agriculture|mining|manufacturing|industry|transport|trade|tourism|energy|resource)\b",
           "Population and migration, settlements, agriculture, mining, manufacturing, transport and trade, and natural resources.", aliases=["human geography", "economic geography", "population", "settlement"], rank=4),
         T("Regional Geography of Nigeria and West Africa", 14, r"\b(nigeria|west africa|ecowas|lagos|kano|niger|benue|jos plateau|cocoa|groundnut|oil palm|crude oil|kainji|relief of nigeria)\b",
           "The relief, drainage, climate, vegetation, population and economic activities of Nigeria and West Africa.", aliases=["nigeria", "west africa", "regional geography"], rank=5),
         T("Environment and Hazards", 6, r"\b(environment|pollution|deforestation|desertification|flood|gully erosion|climate change|conservation|hazard|drought|oil spill)\b",
           "Environmental problems and hazards (desertification, gully erosion, flooding, pollution) and conservation.", aliases=["environmental resources", "hazards", "environmental problems"], rank=6),
     ]},
    {"slug": "agric", "label": "Agricultural Science", "names": ["agricultural science", "agriculture", "agric"], "jamb": 40, "ordered": False,
     "aloc": ["agricultural-science", "agriculture", "agric"],
     "topics": [
         T("General Agriculture", 14, r"\b(agricultur|land tenure|land use|subsistence|commercial farming|farm settlement|government policy|extension|agricultural law|ADP|NAFPP|OFN)\b",
           "The meaning and importance of agriculture, problems of agriculture in Nigeria, land tenure, government programmes and extension.", aliases=["general agriculture", "introduction to agriculture"], rank=0),
         T("Soil Science", 16, r"\b(soil|loam|clay|sand|humus|leaching|fertili[sz]er|manure|nitrogen|phosphorus|potassium|ph\b|soil erosion|irrigation|drainage|soil profile|nutrient)\b",
           "Soil formation, profile and texture, soil nutrients, fertilisers and manures, soil erosion, irrigation and drainage.", aliases=["soil", "soil fertility"], rank=1),
         T("Crop Production", 20, r"\b(crop|maize|cassava|yam|rice|cowpea|cocoa|oil palm|planting|germination|nursery|weed|pest|disease|harvest|storage|propagat|rotation|spacing|cultivat)\b",
           "Classification and husbandry of major crops, propagation, crop pests and diseases, weeds, harvesting and storage.", aliases=["crop husbandry", "crop production", "crop protection"], rank=2),
         T("Animal Production", 20, r"\b(livestock|poultry|cattle|goat|sheep|pig|rabbit|fish|breed|feed|ration|ruminant|digestive|disease of|vaccin|parasite|housing|incubat|egg|milk)\b",
           "Classification and husbandry of farm animals, animal nutrition, reproduction and breeding, animal diseases and parasites, fish farming.", aliases=["animal husbandry", "animal production", "livestock"], rank=3),
         T("Farm Machinery and Engineering", 10, r"\b(tractor|plough|harrow|ridger|cultivator|implement|machine|mechani[sz]ation|farm tools?|cutlass|hoe|engine|surveying)\b",
           "Simple farm tools, farm machinery and implements, mechanisation and farm power.", aliases=["agricultural engineering", "farm mechanisation", "farm machinery"], rank=4),
         T("Agricultural Economics and Extension", 14, r"\b(farm management|record|budget|cost|profit|market|marketing|cooperative|credit|loan|insurance|demand|supply|price|labour|capital)\b",
           "Farm management and records, agricultural finance and credit, marketing of produce and cooperatives.", aliases=["agricultural economics", "farm management", "agricultural extension"], rank=5),
         T("Forestry and Wildlife", 6, r"\b(forest|forestry|timber|afforestation|deforestation|agroforestry|wildlife|game reserve|conservation)\b",
           "Forestry, agroforestry and wildlife conservation.", aliases=["forestry", "wildlife"], rank=6),
     ]},
    {"slug": "computer", "label": "Computer Studies", "names": ["computer studies", "computer science", "computer", "ict", "data processing"], "jamb": 40, "ordered": False,
     "aloc": ["computer-studies", "computer", "computer-science"],
     "topics": [
         T("History and Classification of Computers", 12, r"\b(abacus|pascal|babbage|analytical engine|generation of computers|vacuum tube|transistor|integrated circuit|analog|digital|hybrid|mainframe|mini ?computer|micro ?computer|supercomputer)\b",
           "The history of computing devices, generations of computers, and classification by type, size and purpose.", aliases=["history of computers", "classification of computers"], rank=0),
         T("Computer Hardware", 20, r"\b(hardware|cpu|processor|alu|control unit|register|memory|ram|rom|cache|hard disk|storage|input device|output device|keyboard|mouse|printer|monitor|scanner|motherboard|port|bus)\b",
           "Parts of a computer: the CPU, memory and storage, input and output devices, and how they work together.", aliases=["hardware", "computer hardware", "input and output devices", "memory"], rank=1),
         T("Software and Operating Systems", 16, r"\b(software|operating system|windows|linux|utility|application package|word processor|spreadsheet|database|presentation|antivirus|system software|driver|file management|gui)\b",
           "System and application software, operating systems, word processing, spreadsheets, databases and presentation packages.", aliases=["software", "operating systems", "application packages"], rank=2),
         T("Data Representation and Logic", 14, r"\b(binary|octal|hexadecimal|bit|byte|ascii|number system|logic gate|and gate|or gate|not gate|nand|nor|truth table|boolean)\b",
           "Number systems and conversion (binary, octal, hexadecimal), units of data, character codes, logic gates and truth tables.", aliases=["number systems", "data representation", "logic gates", "boolean logic"], rank=3),
         T("Programming and Algorithms", 16, r"\b(algorithm|flowchart|pseudocode|program|programming language|basic|python|qbasic|variable|loop|if statement|compiler|interpreter|assembler|high-level|low-level|machine language|debug)\b",
           "Problem solving with algorithms, flowcharts and pseudocode, programming languages, translators and simple BASIC or Python programs.", aliases=["programming", "algorithm", "flowchart", "high level languages"], rank=4),
         T("Networks, Internet and Data Processing", 14, r"\b(network|lan|wan|man\b|topology|internet|email|www|website|browser|protocol|modem|router|data processing|file organi[sz]ation|record|field)\b",
           "Data processing and file organisation, computer networks and topologies, the internet, email and the web.", aliases=["internet", "networking", "data processing", "computer networks"], rank=5),
         T("Computer Ethics, Safety and Careers", 8, r"\b(virus|malware|hack|security|password|ethics|copyright|piracy|health|ergonomic|maintenance|career|cyber)\b",
           "Computer viruses and security, ethics and the law, safety and maintenance, careers in computing.", aliases=["computer ethics", "safety measures", "maintenance", "cyber security"], rank=6),
     ]},
    {"slug": "history", "label": "History", "names": ["history"], "jamb": 40, "ordered": False, "aloc": ["history"],
     "topics": [
         T("Pre-colonial Nigeria", 22, r"\b(nok|ife|benin|oyo|kanem|borno|hausa states|igbo-ukwu|jukun|nupe|igala|tiv|ijaw|efik|pre-?colonial|state formation|trans-?saharan|old oyo|alaafin|oba|emir)\b",
           "The peoples and states of Nigeria before 1800: Nok, Ife, Benin, Oyo, Kanem-Borno, the Hausa states, the Igbo and the Niger Delta, and their trade.", aliases=["pre-colonial nigeria", "nigerian peoples and states"], rank=0),
         T("Nineteenth Century Nigeria", 18, r"\b(sokoto|jihad|uthman dan fodio|caliphate|yoruba wars|ibadan|ijaye|missionar|abolition|slave trade|legitimate trade|palm oil|jaja|nana|consul|royal niger company)\b",
           "The Sokoto jihad, the Yoruba wars, the abolition of the slave trade and legitimate trade, missionaries and the British penetration.", aliases=["19th century", "nineteenth century", "sokoto jihad"], rank=1),
         T("Colonial Rule in Nigeria", 18, r"\b(colonial|indirect rule|lugard|amalgamation|1914|warrant chief|aba women|taxation|colonial economy|resistance|british conquest)\b",
           "The British conquest, amalgamation, indirect rule, the colonial economy and reactions to colonial rule.", aliases=["colonial era", "colonial administration", "british rule"], rank=2),
         T("Nationalism and Independence", 14, r"\b(nationalis|herbert macaulay|azikiwe|awolowo|ahmadu bello|nncp|ncnc|action group|npc|constitution|independence|1960|richards|macpherson|lyttleton)\b",
           "The rise of nationalism, political parties and leaders, constitutional development and independence.", aliases=["nationalism", "independence", "decolonisation"], rank=3),
         T("Nigeria since Independence", 14, r"\b(first republic|coup|civil war|biafra|military|gowon|murtala|obasanjo|shagari|babangida|abacha|second republic|fourth republic|state creation|1999|democracy)\b",
           "Nigeria after 1960: the First Republic, military rule, the civil war, state creation and the return to democracy.", aliases=["post-independence", "military rule", "civil war"], rank=4),
         T("Africa and the Wider World", 14, r"\b(mali|songhai|ghana empire|ashanti|dahomey|zulu|mfecane|apartheid|scramble for africa|berlin conference|oau|african union|ecowas|pan-?african|nkrumah|mandela)\b",
           "Empires of West Africa, the scramble for Africa, African nationalism, apartheid, and African and international organisations.", aliases=["african history", "west african history", "africa"], rank=5),
     ]},
    {"slug": "civic", "label": "Civic Education", "names": ["civic education", "civics", "civic"], "jamb": 0, "exams": ["waec"], "ordered": False,
     "aloc": ["civiledu", "civic-education", "civic"],
     "topics": [
         T("Values and National Consciousness", 18, r"\b(value|integrity|honesty|contentment|discipline|courage|cooperation|self-reliance|national consciousness|national identity|national symbol|anthem|pledge|unity|patriotism)\b",
           "Values such as honesty, integrity, discipline and cooperation, national consciousness, identity, symbols and unity.", aliases=["values", "national values", "national consciousness"], rank=0),
         T("Citizenship and Human Rights", 20, r"\b(citizen|citizenship|right|human rights|duties|obligations|freedom|udhr|fundamental|rule of law|naturali[sz]ation)\b",
           "Citizenship, the rights and duties of citizens, human rights and their protection, and the rule of law.", aliases=["citizenship", "human rights", "rule of law"], rank=1),
         T("Democracy and Government", 18, r"\b(democracy|election|vote|voting|inec|political party|political apathy|constitution|arms of government|federalism|public service|civil society)\b",
           "Democracy, elections and political participation, constitutional government, public service and civil society.", aliases=["democracy", "political participation", "government"], rank=2),
         T("Social Problems", 26, r"\b(drug|abuse|cultism|human trafficking|hiv|aids|corruption|examination malpractice|youth empowerment|unemployment|violence|kidnapping|terrorism|traffic|road safety)\b",
           "Social problems and their solutions: drug abuse, cultism, human trafficking, HIV and AIDS, corruption, examination malpractice and road safety.", aliases=["social issues", "drug abuse", "cultism", "human trafficking", "hiv aids"], rank=3),
         T("Interpersonal Relationships and Community", 18, r"\b(relationship|family|friend|community|conflict|peace|tolerance|leadership|followership|community service|volunteer|emotional intelligence)\b",
           "Interpersonal relationships, leadership and followership, community service and peaceful conflict resolution.", aliases=["interpersonal relationships", "community development", "leadership"], rank=4),
     ]},
    {"slug": "phe", "label": "Physical and Health Education", "names": ["physical and health education", "phe", "physical education", "p.h.e"], "jamb": 40, "ordered": False,
     "aloc": ["physical-and-health-education", "phe", "physical-education"],
     "topics": [
         T("Foundations of Physical Education", 14, r"\b(physical education|history of|olympic|philosophy|objectives|play|recreation|leisure)\b",
           "The meaning, history and aims of physical education, play, leisure and recreation, the Olympic movement.", aliases=["foundations", "history of physical education"], rank=0),
         T("Human Anatomy and Physiology", 18, r"\b(bone|skeleton|muscle|joint|ligament|tendon|heart|circulat|respirat|lung|nervous system|anatomy|physiology)\b",
           "The skeletal, muscular, circulatory, respiratory and nervous systems and how they respond to exercise.", aliases=["anatomy", "physiology", "human body"], rank=1),
         T("Physical Fitness and Training", 16, r"\b(fitness|endurance|strength|flexibility|speed|agility|aerobic|anaerobic|warm-?up|cool(ing)? down|training|exercise|interval|circuit)\b",
           "Components of physical fitness, principles and methods of training, warming up and cooling down.", aliases=["physical fitness", "training"], rank=2),
         T("Sports and Games", 22, r"\b(football|athletic|sprint|relay|high jump|long jump|shot put|javelin|discus|basketball|volleyball|handball|table tennis|badminton|swimming|gymnastics|wrestling|boxing|rules?|court|pitch|referee|umpire)\b",
           "The skills, rules, equipment and officiating of athletics, ball games, gymnastics, swimming and combat sports.", aliases=["athletics", "ball games", "sports", "games"], rank=3),
         T("Health Education", 20, r"\b(health|hygiene|nutrition|balanced diet|disease|communicable|immuni[sz]|first aid|drug|alcohol|tobacco|sanitation|environmental health|sex education|safety)\b",
           "Personal and community health, nutrition, communicable diseases and immunisation, first aid and safety, drugs and their effects.", aliases=["health education", "first aid", "nutrition", "personal health"], rank=4),
         T("Sports Administration and Careers", 10, r"\b(administration|organi[sz]ation|management|facilities|equipment|tournament|competition|career|coach|sports council|nsc|federation)\b",
           "Organisation and administration of sports, facilities and equipment, tournaments, and careers in physical education.", aliases=["sports administration", "management of sports"], rank=5),
     ]},
    {"slug": "french", "label": "French", "names": ["french", "french language"], "jamb": 40, "ordered": True, "aloc": [], "lang": "French",
     "topics": [
         T("Compréhension écrite", 30, r"\b(texte|passage|d'apr[eè]s le texte|selon l'auteur)\b",
           "A short reading passage in French followed by questions in French on its meaning, details and vocabulary.", aliases=["comprehension", "reading comprehension"], rank=0, passage=True),
         T("Vocabulaire et expressions", 25, r"\b(synonyme|contraire|signifie|veut dire|expression|mot)\b",
           "French vocabulary: synonyms, opposites, the meaning of words and common expressions in context.", aliases=["vocabulary", "lexis"], rank=1),
         T("Grammaire", 35, r"\b(conjug|verbe|temps|pass[ée] compos[ée]|imparfait|futur|subjonctif|article|pronom|pr[ée]position|adjectif|accord|n[ée]gation)\b|_{2,}",
           "French grammar in sentences with a blank: verb tenses and moods, agreement, articles, pronouns, prepositions and negation.", aliases=["grammar", "structure"], rank=2),
         T("Culture et civilisation", 10, r"\b(francophon|france|paris|culture|civilisation|pays)\b",
           "Simple, well-known facts about the French-speaking world and everyday culture, suitable for secondary-school students.", aliases=["culture", "civilisation", "francophone"], rank=3),
     ]},
    {"slug": "yoruba", "label": "Yoruba", "names": ["yoruba", "yoruba language"], "jamb": 40, "ordered": True, "aloc": [], "lang": "Yoruba (with correct tone marks)",
     "topics": [
         T("Àyọkà (Comprehension)", 25, r"\b(àyọkà|ayoka|passage)\b",
           "A short passage in Yoruba followed by questions in Yoruba on its meaning and details.", aliases=["comprehension", "ayoka"], rank=0, passage=True),
         T("Èdè (Language and Grammar)", 35, r"\b(ìró|iro|fáwẹ̀lì|faweli|kọ́ńsónántì|konsonanti|ohùn|ohun|sílébù|silebu|ọ̀rọ̀ orúkọ|oro oruko|ọ̀rọ̀ ìṣe|oro ise|gbólóhùn|gbolohun|àkọtọ́|akoto)\b",
           "Yoruba sounds, tones and syllables, parts of speech, sentence structure and standard orthography.", aliases=["language", "ede", "grammar"], rank=1),
         T("Lítíréṣọ̀ (Literature)", 20, r"\b(lítíréṣọ̀|litireso|ewì|ewi|eré onítàn|ere onitan|ìtàn àròsọ|itan aroso|òwe|owe|àlọ́|alo|oríkì|oriki|ìjálá|ijala)\b",
           "Yoruba oral literature: òwe (proverbs), àlọ́ (riddles and folktales), oríkì and poetry forms. Do not ask about specific set books.", aliases=["literature", "litireso", "oral literature"], rank=2),
         T("Àṣà (Culture)", 20, r"\b(àṣà|asa|ìgbéyàwó|igbeyawo|ìsìnkú|isinku|ọdún|odun|oúnjẹ|ounje|ìsọmọlórúkọ|isomoloruko|ọba|oba)\b",
           "Yoruba customs and institutions: naming, marriage, burial, festivals, food, dress and traditional government.", aliases=["culture", "asa", "customs"], rank=3),
     ]},
    {"slug": "igbo", "label": "Igbo", "names": ["igbo", "igbo language"], "jamb": 40, "ordered": True, "aloc": [], "lang": "Igbo (standard Igbo, Igbo Izugbe)",
     "topics": [
         T("Agụmagụ Akụkọ (Comprehension)", 25, r"\b(akụkọ|akuko|passage)\b",
           "A short passage in standard Igbo followed by questions in Igbo on its meaning and details.", aliases=["comprehension"], rank=0, passage=True),
         T("Asụsụ (Language and Grammar)", 35, r"\b(ụdaume|udaume|mgbochiume|mgbochiume|ụda|uda|mkpụrụokwu|mkpuruokwu|aha|ngwaa|ahịrịokwu|ahiriokwu|nkebiokwu|mkpụrụ)\b",
           "Igbo sounds and tones, vowel harmony, syllables, parts of speech, sentence structure and standard orthography.", aliases=["language", "asusu", "grammar"], rank=1),
         T("Agụmagụ (Literature)", 20, r"\b(agụmagụ|agumagu|abụ|abu|ejije|akụkọ ifo|akuko ifo|ilu|gwa m gwa m|egwu)\b",
           "Igbo oral literature: ilu (proverbs), gwa m gwa m (riddles), akụkọ ifo (folktales), songs and poetry forms. Do not ask about specific set books.", aliases=["literature", "agumagu", "oral literature"], rank=2),
         T("Omenala (Culture)", 20, r"\b(omenala|alụmdi na nwunye|alumdi|olili ozu|iri ji|ọfọ|ofo|ọzọ|ozo|nri|ezinaụlọ|ezinaulo)\b",
           "Igbo customs and institutions: marriage, burial, the new yam festival, titles, kinship and traditional government.", aliases=["culture", "omenala", "customs"], rank=3),
     ]},
    {"slug": "hausa", "label": "Hausa", "names": ["hausa", "hausa language"], "jamb": 40, "ordered": True, "aloc": [], "lang": "Hausa (standard Kano Hausa, Boko script)",
     "topics": [
         T("Fahimta (Comprehension)", 25, r"\b(fahimta|karatu|passage)\b",
           "A short passage in Hausa followed by questions in Hausa on its meaning and details.", aliases=["comprehension"], rank=0, passage=True),
         T("Harshe (Language and Grammar)", 35, r"\b(harshe|sauti|wasali|baƙi|baki|gaɓa|gaba|suna|aikatau|jinsi|jam'i|jimla|nahawu)\b",
           "Hausa sounds, tones and syllables, gender and plurals, parts of speech, sentence structure and standard spelling.", aliases=["language", "grammar", "nahawu"], rank=1),
         T("Adabi (Literature)", 20, r"\b(adabi|waƙa|waka|wasan kwaikwayo|labari|karin magana|kirari|tatsuniya|habaici|zube)\b",
           "Hausa oral literature: karin magana (proverbs), tatsuniya (folktales), kirari, songs and poetry forms. Do not ask about specific set books.", aliases=["literature", "adabi", "oral literature"], rank=2),
         T("Al'ada (Culture)", 20, r"\b(al'ada|aure|mutuwa|suna|haihuwa|sallah|biki|sarauta|sana'a|abinci|tufafi)\b",
           "Hausa customs and institutions: marriage, naming, burial, festivals, crafts and trades, dress and traditional government.", aliases=["culture", "al'ada", "customs"], rank=3),
     ]},
]

# ---------------------------------------------------------------------------
# Lookups (everything below reads SUBJECTS; do not put subject names anywhere else)
# ---------------------------------------------------------------------------
for _s in SUBJECTS:                                           # defaults for the optional fields
    _s.setdefault("exams", ["jamb", "waec"])
    _s.setdefault("lang", None)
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
        "subjects": [{"slug": s["slug"], "label": s["label"], "jamb": s["jamb"], "exams": s["exams"], "aiOnly": not s["aloc"],
                      "topics": [t["label"] for t in s["topics"]]} for s in SUBJECTS],
        "rules": {s["slug"]: [[label, rx.pattern] for label, rx in _compiled(s["slug"])] for s in SUBJECTS},
        "aliases": {s["slug"]: {_norm(a): t["label"] for t in s["topics"] for a in t["aliases"] + [t["label"]]} for s in SUBJECTS},
        "passage": {s["slug"]: t["label"] for s in SUBJECTS for t in s["topics"] if t["passage"]},
    }
