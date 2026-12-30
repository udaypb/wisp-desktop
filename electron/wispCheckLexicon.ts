import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export interface IrregularVerbForms {
  base: string
  past: string
  participle: string
  third: string
  gerund: string
}

/**
 * High-frequency English words ordered roughly by frequency rank.
 * Used both as an always-available fallback dictionary and to rank edit-distance
 * spelling suggestions so everyday words outrank obscure dictionary entries.
 */
const CORE_FREQUENCY_LIST = (
  'the be to of and a in that have i it for not on with he as you do at this but his by from they we say her she or an will my one all would there their what so up out if about who get which go me when make can like time no just him know take people into year your good some could them see other than then now look only come its over think also back after use two how our work first well way even new want because any these give day most us ' +
  'is are was were been being has had did does doing having made said went gone came come took taken saw seen got gotten gave given found thought told became showed felt left put meant kept let began seemed helped talked turned started might must shall should would could may will ' +
  'am isn arent wasn werent havent hasnt hadnt dont doesnt didnt wont wouldnt couldnt shouldnt cant cannot mustnt mightnt ' +
  'time year people way day man woman child children world life hand part eye place work week case point government company number group problem fact ' +
  'thing things lot lots kind sort type form part side end area line room home house car book word words name question answer issue error mistake sentence paragraph document report essay letter email message note notes file files folder project team user users system software program code data text language grammar spelling punctuation clarity style tone readability ' +
  'able bad best better big black certain clear different early easy economic federal free full good great hard high human important international large late little local long low major military national new old only other political possible public real recent right small social special strong sure true white whole young ' +
  'always never often sometimes usually already still yet soon later today tomorrow yesterday ago ever once twice again here there everywhere somewhere anywhere nowhere ' +
  'above across after against along among around before behind below beneath beside between beyond during except inside into near off onto outside over past since through throughout toward towards under underneath until upon within without ' +
  'although because since unless while whereas whether though however therefore moreover furthermore meanwhile otherwise instead indeed actually basically literally really very quite rather somewhat almost nearly enough too much many few fewer less several both either neither each every all some any none nobody nothing someone somebody something everyone everybody everything anyone anybody anything ' +
  'write writes writing wrote written read reads reading edit edits editing edited check checks checking checked fix fixes fixing fixed proofread proofreads proofreading proofread review reviews reviewing reviewed analyze analyzes analyzing analyzed improve improves improving improved explain explains explaining explained manage manages managing managed create creates creating created build builds building built run runs running ran start starts starting started stop stops stopping stopped open opens opening opened close closes closing closed save saves saving saved load loads loading loaded send sends sending sent receive receives receiving received believe believes believing believed separate separates separating separated occur occurs occurring occurred accommodate accommodates accommodating accommodated recommend recommends recommending recommended ' +
  'necessary independent environment committee calendar beginning address privilege knowledge maintenance rhythm successful surprise weather whether receive weird until definitely separate grammar spelling sentence formation structure passive active voice concise clear accurate natural fluent professional academic business technical casual ' +
  'computer laptop desktop memory disk processor engine local offline privacy fast instant large huge small tiny simple complex modern today users own already minimum requirements system hardware software browser window panel sidebar toolbar button menu settings search filter export import copy paste undo redo accept reject ignore apply ' +
  'ability able about above accept access according account achieve across act action active activity actually add addition additional address admit adopt adult advance advantage advice advise affect afford afraid after afternoon again against age agency agent agree agreement ahead air all allow almost alone along already also although always among amount analysis analyze ancient and anger animal another answer any anyone anything anyway anywhere appear apply approach appropriate approve area argue arm around arrange arrive art article artist as ask aspect assess asset assist assume at attach attack attempt attend attention attitude attorney attract audience author authority available average avoid award aware away ' +
  'baby back bad bag balance ball band bank bar base basic basis be bear beat beautiful because become bed before begin behavior behind believe benefit best better between beyond big bill billion bit black blood blue board body book born both box boy break bring brother budget build building burn business but buy by ' +
  'call camera campaign can cancer candidate capital car card care career carry case catch cause cell center central century certain certainly chair challenge chance change character charge check child choice choose church citizen city civil claim class clear clearly close coach cold collection college color come commercial common community company compare computer concern condition conference Congress consider consumer contain continue control cost could country couple course court cover create crime cultural culture cup current customer cut ' +
  'dark data daughter day dead deal death debate decade decide decision deep defense degree Democrat democratic describe design despite detail determine develop development die difference different difficult dinner direction director discover discuss discussion disease do doctor dog door down draw dream drive drop drug during ' +
  'each early east easy eat economic economy edge education effect effort eight either election else employee end energy enjoy enough enter entire environment environmental especially establish even evening event ever every everybody everyone everything evidence exactly example executive exist expect experience expert explain eye ' +
  'face fact factor fail fall family far fast father fear federal feel feeling few field fight figure fill film final finally financial find fine finger finish fire firm first fish five floor fly focus follow food foot for force foreign forget form former forward four free friend from front full fund future ' +
  'game garden gas general generation get girl give glass go goal good government great green ground group grow growth guess gun guy ' +
  'hair half hand hang happen happy hard have he head health hear heart heat heavy help her here herself high him himself his history hit hold home hope hospital hot hotel hour house how however huge human hundred husband ' +
  'i idea identify if image imagine impact important improve in include including increase indeed indicate individual industry information inside instead institution interest interesting international interview into investment involve issue it item its itself ' +
  'job join just keep key kid kill kind kitchen know knowledge land language large last late later laugh law lawyer lay lead leader learn least leave left leg legal less let letter level lie life light like likely line list listen little live local long look lose loss lot love low ' +
  'machine magazine main maintain major majority make man manage management manager many market marriage material matter may maybe me mean measure media medical meet meeting member memory mention message method middle might military million mind minute miss mission model modern moment money month more morning most mother mouth move movement movie mr mrs much music must my myself ' +
  'name nation national natural nature near nearly necessary need network never new news newspaper next nice night no none nor north not note nothing notice now number ' +
  'occur of off offer office officer official often oh oil ok old on once one only onto open operation opportunity option or order organization other others our out outside over own ' +
  'page pain painting paper parent part participant particular particularly partner party pass past patient pattern pay peace people per perform performance perhaps period person personal phone physical pick picture piece place plan plant play player pm point police policy political politics poor popular population position positive possible power practice prepare present president pressure pretty prevent price private probably problem process produce product production professional professor program project property protect prove provide public pull purpose push put ' +
  'quality question quickly quite race radio raise range rate rather reach read ready real reality realize really reason receive recent recently recognize record red reduce reflect region relate relationship religious remain remember remove report represent Republican require research resource respond response responsibility rest result return reveal rich right rise risk road rock role room rule run ' +
  'safe same save say scene school science scientist score sea season seat second section security see seek seem sell send senior sense series serious serve service set seven several sex sexual shake share she shoot short shot should shoulder show side sign significant similar simple simply since sing single sister sit site situation six size skill skin small smile so social society soldier some somebody someone something sometimes son song soon sort sound source south southern space speak special specific speech spend sport spring staff stage stand standard star start state statement station stay step still stock stop store story strategy street strong structure student study stuff style subject success successful such suddenly suffer suggest summer support sure surface system ' +
  'table take talk task tax teach teacher team technology television tell ten tend term test than thank that the their them themselves then theory there these they thing think third this those though thought thousand threat three through throughout throw thus time to today together tonight too top total touch toward town trade traditional training travel treat treatment tree trial trip trouble true truth try turn tv two type ' +
  'under understand unit until up upon us use usually value various very victim view violence visit voice vote wait walk wall want war watch water way we weapon wear week weight well west western what whatever when where whether which while white who whole whom whose why wide wife will win wind window wish with within without woman wonder word work worker world worry would write writer wrong yard yeah year yes yet you young your yourself ' +
  'app apps workspace workspaces markdown html json yaml xml typescript javascript python rust swift react electron vite tailwind api mcp server client endpoint request response token tokens session sync crdt offline desktop mac macos windows linux gui ui ux modal drawer toolbar badge button input textarea editor document documents paragraph paragraphs sentence sentences clause clauses phrase phrases wordsmith grammarly wisp wispcheck insync graphwisp pdfwisp omniglass ' +
  'monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december ' +
  'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion trillion first second third fourth fifth sixth seventh eighth ninth tenth'
).split(/\s+/)

export const IRREGULAR_VERBS: IrregularVerbForms[] = [
  { base: 'arise', past: 'arose', participle: 'arisen', third: 'arises', gerund: 'arising' },
  { base: 'awake', past: 'awoke', participle: 'awoken', third: 'awakes', gerund: 'awaking' },
  { base: 'be', past: 'was', participle: 'been', third: 'is', gerund: 'being' },
  { base: 'bear', past: 'bore', participle: 'borne', third: 'bears', gerund: 'bearing' },
  { base: 'beat', past: 'beat', participle: 'beaten', third: 'beats', gerund: 'beating' },
  { base: 'become', past: 'became', participle: 'become', third: 'becomes', gerund: 'becoming' },
  { base: 'begin', past: 'began', participle: 'begun', third: 'begins', gerund: 'beginning' },
  { base: 'bend', past: 'bent', participle: 'bent', third: 'bends', gerund: 'bending' },
  { base: 'bet', past: 'bet', participle: 'bet', third: 'bets', gerund: 'betting' },
  { base: 'bind', past: 'bound', participle: 'bound', third: 'binds', gerund: 'binding' },
  { base: 'bite', past: 'bit', participle: 'bitten', third: 'bites', gerund: 'biting' },
  { base: 'bleed', past: 'bled', participle: 'bled', third: 'bleeds', gerund: 'bleeding' },
  { base: 'blow', past: 'blew', participle: 'blown', third: 'blows', gerund: 'blowing' },
  { base: 'break', past: 'broke', participle: 'broken', third: 'breaks', gerund: 'breaking' },
  { base: 'breed', past: 'bred', participle: 'bred', third: 'breeds', gerund: 'breeding' },
  { base: 'bring', past: 'brought', participle: 'brought', third: 'brings', gerund: 'bringing' },
  { base: 'build', past: 'built', participle: 'built', third: 'builds', gerund: 'building' },
  { base: 'burn', past: 'burned', participle: 'burned', third: 'burns', gerund: 'burning' },
  { base: 'burst', past: 'burst', participle: 'burst', third: 'bursts', gerund: 'bursting' },
  { base: 'buy', past: 'bought', participle: 'bought', third: 'buys', gerund: 'buying' },
  { base: 'catch', past: 'caught', participle: 'caught', third: 'catches', gerund: 'catching' },
  { base: 'choose', past: 'chose', participle: 'chosen', third: 'chooses', gerund: 'choosing' },
  { base: 'come', past: 'came', participle: 'come', third: 'comes', gerund: 'coming' },
  { base: 'cost', past: 'cost', participle: 'cost', third: 'costs', gerund: 'costing' },
  { base: 'creep', past: 'crept', participle: 'crept', third: 'creeps', gerund: 'creeping' },
  { base: 'cut', past: 'cut', participle: 'cut', third: 'cuts', gerund: 'cutting' },
  { base: 'deal', past: 'dealt', participle: 'dealt', third: 'deals', gerund: 'dealing' },
  { base: 'dig', past: 'dug', participle: 'dug', third: 'digs', gerund: 'digging' },
  { base: 'do', past: 'did', participle: 'done', third: 'does', gerund: 'doing' },
  { base: 'draw', past: 'drew', participle: 'drawn', third: 'draws', gerund: 'drawing' },
  { base: 'drink', past: 'drank', participle: 'drunk', third: 'drinks', gerund: 'drinking' },
  { base: 'drive', past: 'drove', participle: 'driven', third: 'drives', gerund: 'driving' },
  { base: 'eat', past: 'ate', participle: 'eaten', third: 'eats', gerund: 'eating' },
  { base: 'fall', past: 'fell', participle: 'fallen', third: 'falls', gerund: 'falling' },
  { base: 'feed', past: 'fed', participle: 'fed', third: 'feeds', gerund: 'feeding' },
  { base: 'feel', past: 'felt', participle: 'felt', third: 'feels', gerund: 'feeling' },
  { base: 'fight', past: 'fought', participle: 'fought', third: 'fights', gerund: 'fighting' },
  { base: 'find', past: 'found', participle: 'found', third: 'finds', gerund: 'finding' },
  { base: 'flee', past: 'fled', participle: 'fled', third: 'flees', gerund: 'fleeing' },
  { base: 'fly', past: 'flew', participle: 'flown', third: 'flies', gerund: 'flying' },
  { base: 'forbid', past: 'forbade', participle: 'forbidden', third: 'forbids', gerund: 'forbidding' },
  { base: 'forget', past: 'forgot', participle: 'forgotten', third: 'forgets', gerund: 'forgetting' },
  { base: 'forgive', past: 'forgave', participle: 'forgiven', third: 'forgives', gerund: 'forgiving' },
  { base: 'freeze', past: 'froze', participle: 'frozen', third: 'freezes', gerund: 'freezing' },
  { base: 'get', past: 'got', participle: 'gotten', third: 'gets', gerund: 'getting' },
  { base: 'give', past: 'gave', participle: 'given', third: 'gives', gerund: 'giving' },
  { base: 'go', past: 'went', participle: 'gone', third: 'goes', gerund: 'going' },
  { base: 'grow', past: 'grew', participle: 'grown', third: 'grows', gerund: 'growing' },
  { base: 'hang', past: 'hung', participle: 'hung', third: 'hangs', gerund: 'hanging' },
  { base: 'have', past: 'had', participle: 'had', third: 'has', gerund: 'having' },
  { base: 'hear', past: 'heard', participle: 'heard', third: 'hears', gerund: 'hearing' },
  { base: 'hide', past: 'hid', participle: 'hidden', third: 'hides', gerund: 'hiding' },
  { base: 'hit', past: 'hit', participle: 'hit', third: 'hits', gerund: 'hitting' },
  { base: 'hold', past: 'held', participle: 'held', third: 'holds', gerund: 'holding' },
  { base: 'hurt', past: 'hurt', participle: 'hurt', third: 'hurts', gerund: 'hurting' },
  { base: 'keep', past: 'kept', participle: 'kept', third: 'keeps', gerund: 'keeping' },
  { base: 'know', past: 'knew', participle: 'known', third: 'knows', gerund: 'knowing' },
  { base: 'lay', past: 'laid', participle: 'laid', third: 'lays', gerund: 'laying' },
  { base: 'lead', past: 'led', participle: 'led', third: 'leads', gerund: 'leading' },
  { base: 'leave', past: 'left', participle: 'left', third: 'leaves', gerund: 'leaving' },
  { base: 'lend', past: 'lent', participle: 'lent', third: 'lends', gerund: 'lending' },
  { base: 'let', past: 'let', participle: 'let', third: 'lets', gerund: 'letting' },
  { base: 'lie', past: 'lay', participle: 'lain', third: 'lies', gerund: 'lying' },
  { base: 'light', past: 'lit', participle: 'lit', third: 'lights', gerund: 'lighting' },
  { base: 'lose', past: 'lost', participle: 'lost', third: 'loses', gerund: 'losing' },
  { base: 'make', past: 'made', participle: 'made', third: 'makes', gerund: 'making' },
  { base: 'mean', past: 'meant', participle: 'meant', third: 'means', gerund: 'meaning' },
  { base: 'meet', past: 'met', participle: 'met', third: 'meets', gerund: 'meeting' },
  { base: 'pay', past: 'paid', participle: 'paid', third: 'pays', gerund: 'paying' },
  { base: 'put', past: 'put', participle: 'put', third: 'puts', gerund: 'putting' },
  { base: 'quit', past: 'quit', participle: 'quit', third: 'quits', gerund: 'quitting' },
  { base: 'read', past: 'read', participle: 'read', third: 'reads', gerund: 'reading' },
  { base: 'ride', past: 'rode', participle: 'ridden', third: 'rides', gerund: 'riding' },
  { base: 'ring', past: 'rang', participle: 'rung', third: 'rings', gerund: 'ringing' },
  { base: 'rise', past: 'rose', participle: 'risen', third: 'rises', gerund: 'rising' },
  { base: 'run', past: 'ran', participle: 'run', third: 'runs', gerund: 'running' },
  { base: 'say', past: 'said', participle: 'said', third: 'says', gerund: 'saying' },
  { base: 'see', past: 'saw', participle: 'seen', third: 'sees', gerund: 'seeing' },
  { base: 'seek', past: 'sought', participle: 'sought', third: 'seeks', gerund: 'seeking' },
  { base: 'sell', past: 'sold', participle: 'sold', third: 'sells', gerund: 'selling' },
  { base: 'send', past: 'sent', participle: 'sent', third: 'sends', gerund: 'sending' },
  { base: 'set', past: 'set', participle: 'set', third: 'sets', gerund: 'setting' },
  { base: 'shake', past: 'shook', participle: 'shaken', third: 'shakes', gerund: 'shaking' },
  { base: 'shine', past: 'shone', participle: 'shone', third: 'shines', gerund: 'shining' },
  { base: 'shoot', past: 'shot', participle: 'shot', third: 'shoots', gerund: 'shooting' },
  { base: 'show', past: 'showed', participle: 'shown', third: 'shows', gerund: 'showing' },
  { base: 'shrink', past: 'shrank', participle: 'shrunk', third: 'shrinks', gerund: 'shrinking' },
  { base: 'shut', past: 'shut', participle: 'shut', third: 'shuts', gerund: 'shutting' },
  { base: 'sing', past: 'sang', participle: 'sung', third: 'sings', gerund: 'singing' },
  { base: 'sink', past: 'sank', participle: 'sunk', third: 'sinks', gerund: 'sinking' },
  { base: 'sit', past: 'sat', participle: 'sat', third: 'sits', gerund: 'sitting' },
  { base: 'sleep', past: 'slept', participle: 'slept', third: 'sleeps', gerund: 'sleeping' },
  { base: 'slide', past: 'slid', participle: 'slid', third: 'slides', gerund: 'sliding' },
  { base: 'speak', past: 'spoke', participle: 'spoken', third: 'speaks', gerund: 'speaking' },
  { base: 'spend', past: 'spent', participle: 'spent', third: 'spends', gerund: 'spending' },
  { base: 'spin', past: 'spun', participle: 'spun', third: 'spins', gerund: 'spinning' },
  { base: 'split', past: 'split', participle: 'split', third: 'splits', gerund: 'splitting' },
  { base: 'spread', past: 'spread', participle: 'spread', third: 'spreads', gerund: 'spreading' },
  { base: 'stand', past: 'stood', participle: 'stood', third: 'stands', gerund: 'standing' },
  { base: 'steal', past: 'stole', participle: 'stolen', third: 'steals', gerund: 'stealing' },
  { base: 'stick', past: 'stuck', participle: 'stuck', third: 'sticks', gerund: 'sticking' },
  { base: 'strike', past: 'struck', participle: 'struck', third: 'strikes', gerund: 'striking' },
  { base: 'strive', past: 'strove', participle: 'striven', third: 'strives', gerund: 'striving' },
  { base: 'swear', past: 'swore', participle: 'sworn', third: 'swears', gerund: 'swearing' },
  { base: 'sweep', past: 'swept', participle: 'swept', third: 'sweeps', gerund: 'sweeping' },
  { base: 'swim', past: 'swam', participle: 'swum', third: 'swims', gerund: 'swimming' },
  { base: 'swing', past: 'swung', participle: 'swung', third: 'swings', gerund: 'swinging' },
  { base: 'take', past: 'took', participle: 'taken', third: 'takes', gerund: 'taking' },
  { base: 'teach', past: 'taught', participle: 'taught', third: 'teaches', gerund: 'teaching' },
  { base: 'tear', past: 'tore', participle: 'torn', third: 'tears', gerund: 'tearing' },
  { base: 'tell', past: 'told', participle: 'told', third: 'tells', gerund: 'telling' },
  { base: 'think', past: 'thought', participle: 'thought', third: 'thinks', gerund: 'thinking' },
  { base: 'throw', past: 'threw', participle: 'thrown', third: 'throws', gerund: 'throwing' },
  { base: 'understand', past: 'understood', participle: 'understood', third: 'understands', gerund: 'understanding' },
  { base: 'wake', past: 'woke', participle: 'woken', third: 'wakes', gerund: 'waking' },
  { base: 'wear', past: 'wore', participle: 'worn', third: 'wears', gerund: 'wearing' },
  { base: 'weave', past: 'wove', participle: 'woven', third: 'weaves', gerund: 'weaving' },
  { base: 'weep', past: 'wept', participle: 'wept', third: 'weeps', gerund: 'weeping' },
  { base: 'win', past: 'won', participle: 'won', third: 'wins', gerund: 'winning' },
  { base: 'wind', past: 'wound', participle: 'wound', third: 'winds', gerund: 'winding' },
  { base: 'withdraw', past: 'withdrew', participle: 'withdrawn', third: 'withdraws', gerund: 'withdrawing' },
  { base: 'write', past: 'wrote', participle: 'written', third: 'writes', gerund: 'writing' },
]

export const IRREGULAR_PLURALS: Record<string, string> = {
  children: 'child',
  men: 'man',
  women: 'woman',
  feet: 'foot',
  teeth: 'tooth',
  geese: 'goose',
  mice: 'mouse',
  lice: 'louse',
  oxen: 'ox',
  people: 'person',
  criteria: 'criterion',
  phenomena: 'phenomenon',
  analyses: 'analysis',
  theses: 'thesis',
  crises: 'crisis',
  bases: 'basis',
  hypotheses: 'hypothesis',
  indices: 'index',
  matrices: 'matrix',
  vertices: 'vertex',
  appendices: 'appendix',
  cacti: 'cactus',
  fungi: 'fungus',
  nuclei: 'nucleus',
  stimuli: 'stimulus',
  alumni: 'alumnus',
  syllabi: 'syllabus',
  data: 'datum',
  media: 'medium',
}

export const UNCOUNTABLE_NOUNS = new Set([
  'information',
  'advice',
  'equipment',
  'software',
  'hardware',
  'research',
  'feedback',
  'evidence',
  'knowledge',
  'furniture',
  'luggage',
  'baggage',
  'traffic',
  'weather',
  'homework',
  'money',
  'water',
  'milk',
  'sugar',
  'rice',
  'salt',
  'butter',
  'bread',
  'music',
  'happiness',
  'progress',
  'news',
  'economics',
  'mathematics',
  'physics',
  'politics',
  'ethics',
  'linguistics',
  'scenery',
  'machinery',
  'stuff',
])

/**
 * High-confidence common English misspellings mapped directly to their correction.
 * Checked before dictionary lookup so archaic collisions (like "untill") are still fixed.
 */
export const COMMON_MISSPELLINGS: Record<string, string> = {
  abscence: 'absence',
  absense: 'absence',
  accomodate: 'accommodate',
  acommodate: 'accommodate',
  acheive: 'achieve',
  achive: 'achieve',
  acknowlege: 'acknowledge',
  acquaintence: 'acquaintance',
  aquire: 'acquire',
  adress: 'address',
  adultry: 'adultery',
  advertisment: 'advertisement',
  adviseable: 'advisable',
  agressive: 'aggressive',
  algoritm: 'algorithm',
  algorythm: 'algorithm',
  allmost: 'almost',
  alot: 'a lot',
  alright: 'all right',
  amature: 'amateur',
  anual: 'annual',
  apparant: 'apparent',
  aparent: 'apparent',
  appologize: 'apologize',
  appreciate: 'appreciate',
  aproximate: 'approximate',
  arguement: 'argument',
  artical: 'article',
  assistanse: 'assistance',
  athelete: 'athlete',
  atempt: 'attempt',
  attendence: 'attendance',
  availabe: 'available',
  availble: 'available',
  awfull: 'awful',
  basicly: 'basically',
  beatiful: 'beautiful',
  beutiful: 'beautiful',
  becuase: 'because',
  beacuse: 'because',
  becasue: 'because',
  beganning: 'beginning',
  begining: 'beginning',
  beleive: 'believe',
  belive: 'believe',
  benificial: 'beneficial',
  benefical: 'beneficial',
  buisness: 'business',
  busness: 'business',
  calender: 'calendar',
  camoflage: 'camouflage',
  carreer: 'career',
  catagory: 'category',
  cemetery: 'cemetery',
  cemetary: 'cemetery',
  changable: 'changeable',
  cheif: 'chief',
  childern: 'children',
  choise: 'choice',
  clarrify: 'clarify',
  colleague: 'colleague',
  collegue: 'colleague',
  colum: 'column',
  comming: 'coming',
  commited: 'committed',
  commitee: 'committee',
  committe: 'committee',
  compair: 'compare',
  comparision: 'comparison',
  compatability: 'compatibility',
  compatable: 'compatible',
  competant: 'competent',
  completly: 'completely',
  conceed: 'concede',
  concieve: 'conceive',
  concensus: 'consensus',
  condemn: 'condemn',
  confidant: 'confident',
  congradulations: 'congratulations',
  consciencious: 'conscientious',
  concious: 'conscious',
  consistant: 'consistent',
  continous: 'continuous',
  controling: 'controlling',
  convienient: 'convenient',
  conveniant: 'convenient',
  copywrite: 'copyright',
  correspondance: 'correspondence',
  critisize: 'criticize',
  curiousity: 'curiosity',
  decieve: 'deceive',
  decison: 'decision',
  definate: 'definite',
  definately: 'definitely',
  definitly: 'definitely',
  defintely: 'definitely',
  depenant: 'dependent',
  dependance: 'dependence',
  desparate: 'desperate',
  develope: 'develop',
  developement: 'development',
  diferent: 'different',
  diffrent: 'different',
  dilema: 'dilemma',
  disapear: 'disappear',
  disapoint: 'disappoint',
  disapprove: 'disapprove',
  disasterous: 'disastrous',
  disipline: 'discipline',
  discusson: 'discussion',
  documant: 'document',
  documentaion: 'documentation',
  ecstacy: 'ecstasy',
  efficency: 'efficiency',
  efort: 'effort',
  eighth: 'eighth',
  elegible: 'eligible',
  embarass: 'embarrass',
  embarassing: 'embarrassing',
  enviroment: 'environment',
  environement: 'environment',
  equiped: 'equipped',
  equiptment: 'equipment',
  especialy: 'especially',
  exagerate: 'exaggerate',
  excede: 'exceed',
  excellant: 'excellent',
  excercise: 'exercise',
  existance: 'existence',
  existent: 'existent',
  expirience: 'experience',
  experiance: 'experience',
  explaination: 'explanation',
  extreem: 'extreme',
  familar: 'familiar',
  fascinating: 'fascinating',
  febuary: 'February',
  ficticious: 'fictitious',
  finaly: 'finally',
  flourescent: 'fluorescent',
  foriegn: 'foreign',
  forsee: 'foresee',
  fourty: 'forty',
  freind: 'friend',
  futher: 'further',
  gaurd: 'guard',
  generaly: 'generally',
  goverment: 'government',
  governemnt: 'government',
  grammer: 'grammar',
  gramar: 'grammar',
  gratefull: 'grateful',
  greatful: 'grateful',
  guage: 'gauge',
  guaratee: 'guarantee',
  garantee: 'guarantee',
  guidence: 'guidance',
  happend: 'happened',
  harrass: 'harass',
  heighth: 'height',
  heirarchy: 'hierarchy',
  helpfull: 'helpful',
  heresay: 'hearsay',
  humourous: 'humorous',
  hygene: 'hygiene',
  hypocrisy: 'hypocrisy',
  idealy: 'ideally',
  ignorence: 'ignorance',
  imediately: 'immediately',
  immediatly: 'immediately',
  immedietly: 'immediately',
  implementaion: 'implementation',
  incidently: 'incidentally',
  independant: 'independent',
  independently: 'independently',
  indispensible: 'indispensable',
  infered: 'inferred',
  informaiton: 'information',
  initally: 'initially',
  innoculate: 'inoculate',
  inteligence: 'intelligence',
  intelligance: 'intelligence',
  intersting: 'interesting',
  intresting: 'interesting',
  interupt: 'interrupt',
  irrelevent: 'irrelevant',
  irresistable: 'irresistible',
  jewelery: 'jewelry',
  judgement: 'judgment',
  knowlege: 'knowledge',
  knwo: 'know',
  langauge: 'language',
  languge: 'language',
  laziness: 'laziness',
  liason: 'liaison',
  libary: 'library',
  lisence: 'license',
  lightening: 'lightning',
  littel: 'little',
  lonliness: 'loneliness',
  maintainance: 'maintenance',
  maintenence: 'maintenance',
  managment: 'management',
  manuever: 'maneuver',
  marrige: 'marriage',
  mathmatics: 'mathematics',
  medeval: 'medieval',
  memento: 'memento',
  mesage: 'message',
  millenium: 'millennium',
  minature: 'miniature',
  mischevious: 'mischievous',
  mispell: 'misspell',
  mispeled: 'misspelled',
  mistake: 'mistake',
  momento: 'memento',
  moniter: 'monitor',
  morgage: 'mortgage',
  neccessary: 'necessary',
  necesary: 'necessary',
  neice: 'niece',
  nieghbor: 'neighbor',
  ninty: 'ninety',
  noticable: 'noticeable',
  nowdays: 'nowadays',
  occassion: 'occasion',
  ocassion: 'occasion',
  occured: 'occurred',
  occurence: 'occurrence',
  ocurrence: 'occurrence',
  ommision: 'omission',
  ommit: 'omit',
  opertunity: 'opportunity',
  oportunity: 'opportunity',
  optomistic: 'optimistic',
  orginization: 'organization',
  orignal: 'original',
  outragous: 'outrageous',
  overide: 'override',
  pamplet: 'pamphlet',
  parrallel: 'parallel',
  paralell: 'parallel',
  particualr: 'particular',
  pasttime: 'pastime',
  peice: 'piece',
  percieve: 'perceive',
  performence: 'performance',
  permanant: 'permanent',
  permissable: 'permissible',
  perseverence: 'perseverance',
  persue: 'pursue',
  pharoah: 'pharaoh',
  plagarism: 'plagiarism',
  playwrite: 'playwright',
  posession: 'possession',
  possess: 'possess',
  posible: 'possible',
  postpone: 'postpone',
  potatos: 'potatoes',
  practicle: 'practical',
  preceed: 'precede',
  prefered: 'preferred',
  presance: 'presence',
  privelege: 'privilege',
  priviledge: 'privilege',
  probabaly: 'probably',
  probaly: 'probably',
  proccess: 'process',
  proffesional: 'professional',
  profesional: 'professional',
  programing: 'programming',
  prohbit: 'prohibit',
  pronounciation: 'pronunciation',
  proove: 'prove',
  propoganda: 'propaganda',
  publically: 'publicly',
  quandry: 'quandary',
  questionaire: 'questionnaire',
  realy: 'really',
  reciept: 'receipt',
  recieve: 'receive',
  recieved: 'received',
  recieving: 'receiving',
  recomend: 'recommend',
  reccomend: 'recommend',
  refered: 'referred',
  referance: 'reference',
  refrence: 'reference',
  rehersal: 'rehearsal',
  relevent: 'relevant',
  religous: 'religious',
  rember: 'remember',
  remeber: 'remember',
  repitition: 'repetition',
  resemblence: 'resemblance',
  resistence: 'resistance',
  responce: 'response',
  responsability: 'responsibility',
  restaraunt: 'restaurant',
  resturant: 'restaurant',
  rythm: 'rhythm',
  rithm: 'rhythm',
  sacreligious: 'sacrilegious',
  schedual: 'schedule',
  scedule: 'schedule',
  secratary: 'secretary',
  seperate: 'separate',
  seperated: 'separated',
  seperately: 'separately',
  sergent: 'sergeant',
  shedule: 'schedule',
  shining: 'shining',
  sieze: 'seize',
  similiar: 'similar',
  simlar: 'similar',
  sinceerly: 'sincerely',
  sincerly: 'sincerely',
  skilful: 'skillful',
  somthing: 'something',
  speach: 'speech',
  specificaly: 'specifically',
  statment: 'statement',
  strenght: 'strength',
  studing: 'studying',
  succede: 'succeed',
  succesful: 'successful',
  sucessful: 'successful',
  successfull: 'successful',
  sufficent: 'sufficient',
  sumary: 'summary',
  supercede: 'supersede',
  suprise: 'surprise',
  surprize: 'surprise',
  sytem: 'system',
  tecnology: 'technology',
  teh: 'the',
  hte: 'the',
  taht: 'that',
  tahn: 'than',
  thier: 'their',
  temprature: 'temperature',
  tendancy: 'tendency',
  therefor: 'therefore',
  threshhold: 'threshold',
  tomatos: 'tomatoes',
  tommorow: 'tomorrow',
  tomorow: 'tomorrow',
  tounge: 'tongue',
  traffick: 'traffic',
  transfered: 'transferred',
  truely: 'truly',
  tyrany: 'tyranny',
  underate: 'underrate',
  unfortunatly: 'unfortunately',
  unnecesary: 'unnecessary',
  untill: 'until',
  useage: 'usage',
  usefull: 'useful',
  usally: 'usually',
  usualy: 'usually',
  vacum: 'vacuum',
  vaccum: 'vacuum',
  vegtable: 'vegetable',
  vehical: 'vehicle',
  visious: 'vicious',
  wether: 'whether',
  whereever: 'wherever',
  wich: 'which',
  whcih: 'which',
  wierd: 'weird',
  writting: 'writing',
  writeing: 'writing',
  yeild: 'yield',
}

export const CONTRACTION_FIXES: Record<string, string> = {
  dont: "don't",
  doesnt: "doesn't",
  didnt: "didn't",
  isnt: "isn't",
  arent: "aren't",
  wasnt: "wasn't",
  werent: "weren't",
  havent: "haven't",
  hasnt: "hasn't",
  hadnt: "hadn't",
  wouldnt: "wouldn't",
  couldnt: "couldn't",
  shouldnt: "shouldn't",
  mustnt: "mustn't",
  mightnt: "mightn't",
  youre: "you're",
  theyre: "they're",
  theres: "there's",
  thats: "that's",
  heres: "here's",
  whats: "what's",
  whos: "who's",
  wheres: "where's",
  ive: "I've",
  youve: "you've",
  weve: "we've",
  theyve: "they've",
  youll: "you'll",
  theyll: "they'll",
  youd: "you'd",
  theyd: "they'd",
  hed: "he'd",
  shes: "she's",
  hes: "he's",
  its: 'its', // handled contextually, never blindly replaced here
  im: "I'm",
}

export const UK_TO_US: Record<string, string> = {
  analyse: 'analyze',
  analysed: 'analyzed',
  analysing: 'analyzing',
  apologise: 'apologize',
  behaviour: 'behavior',
  cancelled: 'canceled',
  cancelling: 'canceling',
  catalogue: 'catalog',
  centre: 'center',
  cheque: 'check',
  colour: 'color',
  colours: 'colors',
  coloured: 'colored',
  defence: 'defense',
  dialogue: 'dialog',
  emphasise: 'emphasize',
  favour: 'favor',
  favourite: 'favorite',
  flavour: 'flavor',
  grey: 'gray',
  honour: 'honor',
  humour: 'humor',
  labour: 'labor',
  licence: 'license',
  litre: 'liter',
  metre: 'meter',
  neighbour: 'neighbor',
  organise: 'organize',
  organised: 'organized',
  organising: 'organizing',
  practise: 'practice',
  programme: 'program',
  realise: 'realize',
  realised: 'realized',
  recognise: 'recognize',
  rumour: 'rumor',
  theatre: 'theater',
  travelling: 'traveling',
  travelled: 'traveled',
  vigour: 'vigor',
}

export const US_TO_UK: Record<string, string> = Object.fromEntries(
  Object.entries(UK_TO_US).map(([uk, us]) => [us, uk]),
)

/** Words starting with vowel letters that have a consonant "yoo" or "w" initial sound -> use "a". */
export const A_BEFORE_VOWEL_PREFIXES = [
  'uni',
  'use',
  'usual',
  'utensil',
  'util',
  'euro',
  'eulogy',
  'euphem',
  'euphor',
  'ukulele',
  'uran',
  'utop',
  'one-',
  'once',
]

export const A_BEFORE_VOWEL_EXACT = new Set([
  'one',
  'once',
  'user',
  'users',
  'useful',
  'useless',
  'unit',
  'units',
  'union',
  'unique',
  'uniform',
  'universe',
  'universal',
  'university',
  'united',
  'european',
  'ufo',
  'url',
  'usb',
  'uk',
  'utopia',
  'utopian',
  'utility',
  'utensil',
  'euphemism',
  'eulogy',
  'one-time',
  'one-way',
])

/** Words starting with consonant letters that begin with a silent consonant / vowel sound -> use "an". */
export const AN_BEFORE_CONSONANT_EXACT = new Set([
  'hour',
  'hours',
  'hourly',
  'honest',
  'honestly',
  'honesty',
  'honor',
  'honour',
  'honorable',
  'honourable',
  'honorary',
  'heir',
  'heirs',
  'heiress',
  'heirloom',
  'herb', // American English
  'herbal',
  'mba',
  'mfa',
  'mph',
  'mpg',
  'mri',
  'msa',
  'faq',
  'fbi',
  'fda',
  'fcc',
  'hbo',
  'hdtv',
  'html',
  'http',
  'https',
  'lcd',
  'led',
  'llc',
  'lp',
  'lpn',
  'nato', // usually consonant, keep out
  'nba',
  'nbc',
  'ncaa',
  'nfl',
  'ngo',
  'nhl',
  'npc',
  'npr',
  'nsa',
  'rfp',
  'rsvp',
  'rv',
  'sba',
  'sdk',
  'seo',
  'sms',
  'sql',
  'ssh',
  'ssn',
  'suv',
  'x-ray',
  'xray',
  'xbox',
  'xml',
  'yaml',
])

// Note: 'nato' and 'yaml' start with /n/ and /j/ sounds respectively; remove them from AN_BEFORE_CONSONANT_EXACT
AN_BEFORE_CONSONANT_EXACT.delete('nato')
AN_BEFORE_CONSONANT_EXACT.delete('yaml')

export const EXCLUDED_FALSE_DICT_WORDS = new Set([
  'untill',
  'theyre',
  'thats',
  'theres',
  'whos',
  'youre',
  'didnt',
  'doesnt',
  'isnt',
  'arent',
  'wasnt',
  'werent',
  'havent',
  'hasnt',
  'hadnt',
  'wouldnt',
  'couldnt',
  'shouldnt',
])

const KEYBOARD_NEIGHBORS: Record<string, string> = {
  q: 'wa', w: 'qase', e: 'wsdr', r: 'edft', t: 'rfgy', y: 'tghu', u: 'yhji', i: 'ujko', o: 'iklp', p: 'ol',
  a: 'qwsz', s: 'qwedxz', d: 'erfcxs', f: 'rtgvcd', g: 'tyhbvf', h: 'yujnbg', j: 'uikmnh', k: 'iolmj', l: 'opk',
  z: 'asx', x: 'zsdc', c: 'xdfv', v: 'cfgb', b: 'vghn', n: 'bhjm', m: 'njk',
}

export class LocalEnglishLexicon {
  readonly dictionary = new Set<string>()
  readonly properNouns = new Set<string>()
  readonly freqRank = new Map<string, number>()
  readonly symDeletes = new Map<string, string[]>()
  readonly customWords = new Set<string>()
  readonly verbByForm = new Map<string, IrregularVerbForms>()
  readonly pastParticiples = new Set<string>()
  readonly pastTenseIrregular = new Set<string>()
  private loaded = false
  private systemDictSource: string = 'embedded-core'

  ensureLoaded(): void {
    if (this.loaded) return
    this.loaded = true

    // 1. Load frequency-ranked core vocabulary
    CORE_FREQUENCY_LIST.forEach((raw, idx) => {
      const w = raw.trim().toLowerCase()
      if (!w || EXCLUDED_FALSE_DICT_WORDS.has(w)) return
      this.dictionary.add(w)
      if (!this.freqRank.has(w)) {
        this.freqRank.set(w, idx + 1)
      }
    })

    // 2. Register irregular verbs & plurals
    for (const v of IRREGULAR_VERBS) {
      this.dictionary.add(v.base)
      this.dictionary.add(v.past)
      this.dictionary.add(v.participle)
      this.dictionary.add(v.third)
      this.dictionary.add(v.gerund)
      this.pastParticiples.add(v.participle)
      this.pastTenseIrregular.add(v.past)
      this.verbByForm.set(v.base, v)
      this.verbByForm.set(v.past, v)
      this.verbByForm.set(v.participle, v)
      this.verbByForm.set(v.third, v)
      this.verbByForm.set(v.gerund, v)
    }

    for (const [plural, singular] of Object.entries(IRREGULAR_PLURALS)) {
      this.dictionary.add(plural)
      this.dictionary.add(singular)
    }

    for (const w of UNCOUNTABLE_NOUNS) this.dictionary.add(w)
    for (const [uk, us] of Object.entries(UK_TO_US)) {
      this.dictionary.add(uk)
      this.dictionary.add(us)
    }

    // 3. Load bundled compressed dictionary (Helpers/wispcheck-dict.txt.gz)
    const bundledCandidates = [
      path.join(process.resourcesPath ?? '', 'Helpers', 'wispcheck-dict.txt.gz'),
      path.resolve(__dirname, '../..', 'Helpers', 'wispcheck-dict.txt.gz'),
      path.join(process.cwd(), 'Helpers', 'wispcheck-dict.txt.gz'),
    ]

    let loadedBundled = false
    for (const candidate of bundledCandidates) {
      if (candidate && fs.existsSync(candidate)) {
        try {
          const text = zlib.gunzipSync(fs.readFileSync(candidate)).toString('utf-8')
          this.ingestWordList(text)
          this.systemDictSource = candidate
          loadedBundled = true
          break
        } catch {
          // fall through to system dictionary
        }
      }
    }

    // 4. Augment from macOS/Linux /usr/share/dict/words if available (or fallback if bundled missing)
    const systemDictPaths = ['/usr/share/dict/words', '/usr/share/dict/propernames', '/usr/share/dict/connectives']
    for (const sysPath of systemDictPaths) {
      if (fs.existsSync(sysPath)) {
        try {
          const text = fs.readFileSync(sysPath, 'utf-8')
          this.ingestWordList(text, sysPath.endsWith('propernames'))
          if (!loadedBundled && sysPath.endsWith('words')) {
            this.systemDictSource = sysPath
          }
        } catch {
          // ignore unreadable system files
        }
      }
    }

    // 5. Build SymSpell delete-1 & delete-2 index over top ~12,000 most common/useful words
    // Keeping the SymSpell index bounded to high-frequency + core words ensures < 15ms startup and < 20MB RAM.
    const indexWords = new Set<string>()
    for (const w of this.freqRank.keys()) indexWords.add(w)
    for (const v of Object.values(COMMON_MISSPELLINGS)) {
      if (!v.includes(' ')) indexWords.add(v.toLowerCase())
    }
    for (const w of indexWords) {
      this.indexSymDeletes(w)
    }
  }

  private ingestWordList(text: string, isProperNameList = false): void {
    const lines = text.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i]?.trim()
      if (!raw) continue
      const lower = raw.toLowerCase()
      if (EXCLUDED_FALSE_DICT_WORDS.has(lower)) continue
      if (isProperNameList || (raw[0] >= 'A' && raw[0] <= 'Z')) {
        this.properNouns.add(lower)
      }
      this.dictionary.add(lower)
    }
  }

  private indexSymDeletes(word: string): void {
    if (word.length < 2 || word.length > 24) return
    const deletes = this.generateDeletes(word, 2)
    for (const del of deletes) {
      let bucket = this.symDeletes.get(del)
      if (!bucket) {
        bucket = []
        this.symDeletes.set(del, bucket)
      }
      if (bucket.length < 16 && !bucket.includes(word)) {
        bucket.push(word)
      }
    }
  }

  private generateDeletes(word: string, maxDist: number): string[] {
    const seen = new Set<string>()
    const queue: Array<[string, number]> = [[word, 0]]
    while (queue.length > 0) {
      const [curr, depth] = queue.shift()!
      if (depth >= maxDist) continue
      for (let i = 0; i < curr.length; i++) {
        const deleted = curr.slice(0, i) + curr.slice(i + 1)
        if (deleted.length > 0 && !seen.has(deleted)) {
          seen.add(deleted)
          if (depth + 1 < maxDist) queue.push([deleted, depth + 1])
        }
      }
    }
    return Array.from(seen)
  }

  setCustomWords(words: string[]): void {
    this.ensureLoaded()
    this.customWords.clear()
    for (const w of words) {
      const clean = w.trim().toLowerCase()
      if (clean) {
        this.customWords.add(clean)
        this.indexSymDeletes(clean)
      }
    }
  }

  addCustomWord(word: string): void {
    this.ensureLoaded()
    const clean = word.trim().toLowerCase()
    if (!clean) return
    this.customWords.add(clean)
    this.indexSymDeletes(clean)
  }

  getStats(): { dictionarySize: number; customWordsCount: number; source: string } {
    this.ensureLoaded()
    return {
      dictionarySize: this.dictionary.size,
      customWordsCount: this.customWords.size,
      source: this.systemDictSource,
    }
  }

  isKnownWord(rawWord: string): boolean {
    this.ensureLoaded()
    const lower = rawWord.toLowerCase()

    if (COMMON_MISSPELLINGS[lower] || CONTRACTION_FIXES[lower]) {
      // "its" is in CONTRACTION_FIXES only as marker; it is a real word
      if (lower !== 'its') return false
    }

    if (this.customWords.has(lower) || this.dictionary.has(lower)) return true

    // Possessives: word's or words'
    if (lower.endsWith("'s") || lower.endsWith("’s")) {
      const stem = lower.slice(0, -2)
      if (stem.length >= 2 && this.isKnownBase(stem)) return true
    }
    if (lower.endsWith("s'") || lower.endsWith("s’")) {
      const stem = lower.slice(0, -1)
      if (stem.length >= 2 && this.isKnownBase(stem)) return true
    }

    // Valid apostrophe contractions
    if (lower.includes("'") || lower.includes('’')) {
      const normalized = lower.replace(/’/g, "'")
      if (Object.values(CONTRACTION_FIXES).map((x) => x.toLowerCase()).includes(normalized)) return true
      const [left, right] = normalized.split("'")
      if (
        left &&
        right &&
        ['s', 're', 've', 'll', 'd', 'm', 't'].includes(right) &&
        (this.isKnownBase(left) || ['let', 'that', 'there', 'here', 'what', 'who', 'where', 'how', 'when', 'why', 'it', 'i', 'you', 'we', 'they', 'he', 'she', 'don', 'doesn', 'didn', 'isn', 'aren', 'wasn', 'weren', 'haven', 'hasn', 'hadn', 'wouldn', 'couldn', 'shouldn', 'won', 'can', 'mustn', 'mightn'].includes(left))
      ) {
        return true
      }
    }

    // Hyphenated compound words (e.g., "real-time", "click-through", "local-first")
    if (lower.includes('-')) {
      const parts = lower.split('-').filter(Boolean)
      if (parts.length >= 2 && parts.every((p) => this.isKnownBase(p) || /^\d+$/.test(p))) {
        return true
      }
    }

    return this.isKnownMorphologicalInflection(lower)
  }

  private isKnownBase(word: string): boolean {
    return this.customWords.has(word) || this.dictionary.has(word)
  }

  private isKnownMorphologicalInflection(lower: string): boolean {
    if (lower.length < 4) return false

    // Plurals / 3rd person
    if (lower.endsWith('ies') && lower.length > 4 && this.isKnownBase(`${lower.slice(0, -3)}y`)) return true
    if (lower.endsWith('es') && lower.length > 3 && (this.isKnownBase(lower.slice(0, -2)) || this.isKnownBase(lower.slice(0, -1)))) return true
    if (lower.endsWith('s') && !lower.endsWith('ss') && this.isKnownBase(lower.slice(0, -1))) return true

    // Past / participle
    if (lower.endsWith('ied') && lower.length > 4 && this.isKnownBase(`${lower.slice(0, -3)}y`)) return true
    if (lower.endsWith('ed') && lower.length > 4) {
      const stem = lower.slice(0, -2)
      if (this.isKnownBase(stem) || this.isKnownBase(`${stem}e`)) return true
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2] && this.isKnownBase(stem.slice(0, -1))) return true
    }

    // Gerund / present participle
    if (lower.endsWith('ing') && lower.length > 5) {
      const stem = lower.slice(0, -3)
      if (this.isKnownBase(stem) || this.isKnownBase(`${stem}e`)) return true
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2] && this.isKnownBase(stem.slice(0, -1))) return true
    }

    // Adverbs & adjectives & common derivational suffixes
    if (lower.endsWith('ly') && lower.length > 4) {
      const stem = lower.slice(0, -2)
      if (this.isKnownBase(stem) || (lower.endsWith('ily') && this.isKnownBase(`${lower.slice(0, -3)}y`)) || this.isKnownBase(`${stem}e`)) return true
    }
    for (const suffix of ['ness', 'ment', 'able', 'ible', 'less', 'ful', 'tion', 'ation', 'er', 'ers', 'est']) {
      if (lower.endsWith(suffix) && lower.length > suffix.length + 2) {
        const stem = lower.slice(0, -suffix.length)
        if (this.isKnownBase(stem) || this.isKnownBase(`${stem}e`) || (stem.endsWith('i') && this.isKnownBase(`${stem.slice(0, -1)}y`))) {
          return true
        }
      }
    }

    // Common prefixes
    for (const prefix of ['un', 're', 'pre', 'non', 'dis', 'mis', 'over', 'under', 'multi', 'auto', 'sub', 'inter', 'super', 'anti', 'micro', 'macro']) {
      if (lower.startsWith(prefix) && lower.length > prefix.length + 2) {
        if (this.isKnownBase(lower.slice(prefix.length))) return true
      }
    }

    return false
  }

  suggestCorrections(rawWord: string, limit = 4): string[] {
    this.ensureLoaded()
    const lower = rawWord.toLowerCase()
    const isCapitalized = /^[A-Z][a-z]/.test(rawWord)
    const isAllCaps = rawWord.length > 1 && /^[A-Z]+$/.test(rawWord)

    const formatCase = (candidate: string): string => {
      if (candidate === "I'm" || candidate === "I've" || candidate === 'I' || candidate.startsWith("I'")) {
        return candidate
      }
      if (isAllCaps) return candidate.toUpperCase()
      if (isCapitalized) return candidate[0]!.toUpperCase() + candidate.slice(1)
      return candidate
    }

    if (COMMON_MISSPELLINGS[lower]) {
      return [formatCase(COMMON_MISSPELLINGS[lower]!)]
    }
    if (CONTRACTION_FIXES[lower] && lower !== 'its') {
      return [CONTRACTION_FIXES[lower]!]
    }

    const candidates = new Set<string>()
    if (this.symDeletes.has(lower)) {
      for (const w of this.symDeletes.get(lower)!) candidates.add(w)
    }

    const deletes = this.generateDeletes(lower, Math.min(2, Math.max(1, lower.length - 1)))
    for (const del of deletes) {
      if (this.dictionary.has(del) && !EXCLUDED_FALSE_DICT_WORDS.has(del)) {
        candidates.add(del)
      }
      const bucket = this.symDeletes.get(del)
      if (bucket) {
        for (const w of bucket) candidates.add(w)
      }
    }

    const scored: Array<{ word: string; dist: number; rank: number; keyBonus: number }> = []
    for (const cand of candidates) {
      if (cand === lower || EXCLUDED_FALSE_DICT_WORDS.has(cand)) continue
      const dist = damerauLevenshtein(lower, cand)
      const maxAllowed = lower.length <= 4 ? 1 : 2
      if (dist > maxAllowed) continue
      const rank = this.freqRank.get(cand) ?? 50000
      const keyBonus = firstCharOrKeyboardBonus(lower, cand)
      scored.push({ word: cand, dist, rank, keyBonus })
    }

    scored.sort((a, b) => {
      if (a.dist !== b.dist) return a.dist - b.dist
      if (a.keyBonus !== b.keyBonus) return b.keyBonus - a.keyBonus
      return a.rank - b.rank
    })

    const out: string[] = []
    const seen = new Set<string>()
    for (const item of scored) {
      const formatted = formatCase(item.word)
      if (!seen.has(formatted)) {
        seen.add(formatted)
        out.push(formatted)
        if (out.length >= limit) break
      }
    }
    return out
  }
}

function firstCharOrKeyboardBonus(a: string, b: string): number {
  let bonus = 0
  if (a[0] === b[0]) bonus += 2
  if (a.length === b.length) bonus += 1
  if (a[0] && b[0] && KEYBOARD_NEIGHBORS[a[0]]?.includes(b[0])) bonus += 1
  return bonus
}

export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m
  if (Math.abs(m - n) > 3) return Math.abs(m - n) + 1

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = 0; i <= m; i++) dp[i]![0] = i
  for (let j = 0; j <= n; j++) dp[0]![j] = j

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let val = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost,
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2]![j - 2]! + cost)
      }
      dp[i]![j] = val
    }
  }
  return dp[m]![n]!
}

export const sharedLexicon = new LocalEnglishLexicon()
