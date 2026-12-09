'use strict';
/**
 * Server-side translations (English / Setswana) for messages shown to applicants:
 * validation errors, booking errors and SMS text.
 * Setswana wording should be reviewed by a fluent speaker before going live.
 */
const { formatDate: formatDateEn } = require('./util');

const MONTHS_TN = ['Ferikgong', 'Tlhakole', 'Mopitlo', 'Moranang', 'Motsheganang', 'Seetebosigo', 'Phukwi', 'Phatwe', 'Lwetse', 'Diphalane', 'Ngwanatsele', 'Sedimonthole'];
const DAYS_TN = ['Tshipi', 'Mosupologo', 'Labobedi', 'Laboraro', 'Labone', 'Labotlhano', 'Matlhatso'];

const messages = {
  en: {
    // validation
    'v.first_name': 'Enter a valid first name.',
    'v.middle': 'Use letters only.',
    'v.surname': 'Enter a valid surname.',
    'v.document_type': 'Choose Passport or Omang.',
    'v.application_type': 'Select an application type.',
    'v.birthcert': 'Enter your birth certificate number.',
    'v.omang': 'Omang number must be 9 digits.',
    'v.gender': 'Select a gender.',
    'v.pob': 'Enter your place of birth.',
    'v.phone': 'Enter a valid Botswana mobile number, e.g. 71 234 567.',
    'v.email': 'Enter a valid email address.',
    'v.dob': 'Enter a valid date of birth.',
    'v.minAge': 'You must be at least {n} to apply for an Omang.',
    'v.guardian_name': "Applicants under 18 need a parent or guardian's name.",
    'v.guardian_omang': "Enter the parent or guardian's 9-digit Omang number.",
    'v.docno': 'Enter a valid passport number (letters and numbers only).',
    'v.docnoRequired': 'Enter the number of the passport you are renewing.',
    'v.expiry.passport': 'Enter the expiry date shown on your current passport.',
    'v.expiry.omang': 'Enter the expiry date shown on your current Omang.',
    'v.expiryFar': 'Check the expiry date - it is too far in the future.',
    'v.tooEarly.passport': 'Your passport is valid until {expiry}. Renewals open {n} months before expiry, so you can book from {opens}.',
    'v.tooEarly.omang': 'Your Omang is valid until {expiry}. Renewals open {n} months before expiry, so you can book from {opens}.',
    'v.consent': 'You must agree to the processing of your information to book.',
    'a.office': 'Choose a valid office.',
    'a.date': 'Choose a valid appointment date.',
    'a.past': 'Appointment date cannot be in the past.',
    'a.fromTomorrow': 'Appointments can be booked from tomorrow onwards.',
    'a.window': 'Appointments can only be booked up to {n} days ahead.',
    'a.weekend': 'Offices are closed on weekends. Choose a weekday.',
    'a.time': 'Choose a valid time slot.',
    // booking errors
    'e.fix': 'Please correct the highlighted fields.',
    'e.rate.booking': 'Too many booking attempts. Please try again later.',
    'e.active.passport': 'You already have an active passport booking. Check it on the "Check status" page or wait until it has been processed.',
    'e.active.omang': 'You already have an active Omang booking. Check it on the "Check status" page or wait until it has been processed.',
    'e.slotFull': 'That time slot has just been filled. Please choose another slot.',
    'e.slotFullShort': 'This slot is full.',
    'e.rate.status': 'Too many lookups. Please try again in a few minutes.',
    'e.status.missing': 'Enter your booking reference and your Omang (or birth certificate) number.',
    'e.status.notFound': 'No booking matches that reference and ID number.',
    // SMS
    'sms.svc.passport': 'passport',
    'sms.svc.passport.renewal': 'passport renewal',
    'sms.svc.omang': 'Omang',
    'sms.svc.omang.renewal': 'Omang renewal',
    'sms.received': 'Dumela {name}. Your {svc} booking {ref} at {office} office for {date} {time} has been received and is under review. We will SMS you once it is processed.',
    'sms.approved': 'Dumela {name}. Your {svc} booking {ref} has been ACCEPTED. Go to {office} office on {date} at {time}. You have {days} days (until {deadline}) to complete your application. Bring {bring}.',
    'sms.declined': 'Dumela {name}. Your {svc} booking {ref} was not approved. Reason: {reason}. You may make a new booking at {url}',
    'sms.completed.passport': 'Dumela {name}. Your {svc} application {ref} has been captured at {office} office. You will be notified when your passport is ready for collection.',
    'sms.completed.omang': 'Dumela {name}. Your {svc} application {ref} has been captured at {office} office. You will be notified when your Omang is ready for collection.',
    'and': 'and',
    // documents to bring (in-sentence form)
    'bring.omang': 'your Omang',
    'bring.current_passport': 'your current passport',
    'bring.police_report': 'a police report',
    'bring.damaged_passport': 'the damaged passport',
    'bring.birth_certificate': 'your birth certificate',
    'bring.current_omang': 'your current Omang',
    'bring.damaged_omang': 'the damaged Omang',
    'bring.guardian': 'your parent/guardian',
  },

  tn: {
    'v.first_name': 'Tsenya leina la ntlha le le nepagetseng.',
    'v.middle': 'Dirisa ditlhaka fela.',
    'v.surname': 'Tsenya sefane se se nepagetseng.',
    'v.document_type': 'Tlhopha Lokwalo-tsela kgotsa Omang.',
    'v.application_type': 'Tlhopha mofuta wa kopo.',
    'v.birthcert': 'Tsenya nomore ya setifikeiti sa gago sa matsalo.',
    'v.omang': 'Nomore ya Omang e tshwanetse go nna le dinomoro di le 9.',
    'v.gender': 'Tlhopha bong.',
    'v.pob': 'Tsenya lefelo la gago la matsalo.',
    'v.phone': 'Tsenya nomore ya selefouno ya Botswana e e nepagetseng, sk. 71 234 567.',
    'v.email': 'Tsenya aterese ya imeile e e nepagetseng.',
    'v.dob': 'Tsenya letlha la matsalo le le nepagetseng.',
    'v.minAge': 'O tshwanetse go nna le dingwaga di le {n} bonnye go dira kopo ya Omang.',
    'v.guardian_name': 'Bakopi ba ba ka fa tlase ga dingwaga di le 18 ba tlhoka leina la motsadi kgotsa motlhokomedi.',
    'v.guardian_omang': 'Tsenya nomore ya Omang (dinomoro di le 9) ya motsadi kgotsa motlhokomedi.',
    'v.docno': 'Tsenya nomore ya lokwalo-tsela e e nepagetseng (ditlhaka le dinomoro fela).',
    'v.docnoRequired': 'Tsenya nomore ya lokwalo-tsela lo o lo ntšhafatsang.',
    'v.expiry.passport': 'Tsenya letlha la go fela le le mo lokwalo-tseleng lwa gago.',
    'v.expiry.omang': 'Tsenya letlha la go fela le le mo Omang wa gago.',
    'v.expiryFar': 'Tlhola letlha la go fela - le kgakala thata kwa isagong.',
    'v.tooEarly.passport': 'Lokwalo-tsela lwa gago lo sa ntse lo dira go fitlha {expiry}. Go ntšhafatsa go bulega dikgwedi di le {n} pele lo fela, ka jalo o ka dira peeletso go simolola {opens}.',
    'v.tooEarly.omang': 'Omang wa gago o sa ntse o dira go fitlha {expiry}. Go ntšhafatsa go bulega dikgwedi di le {n} pele o fela, ka jalo o ka dira peeletso go simolola {opens}.',
    'v.consent': 'O tshwanetse go dumela gore tshedimosetso ya gago e dirisiwe pele o ka dira peeletso.',
    'a.office': 'Tlhopha kantoro e e nepagetseng.',
    'a.date': 'Tlhopha letlha la kopano le le nepagetseng.',
    'a.past': 'Letlha la kopano ga le kake la bo le fetile.',
    'a.fromTomorrow': 'Dikopano di ka beelwa go simolola kamoso.',
    'a.window': 'Dikopano di ka beelwa fela go fitlha malatsi a le {n} kwa pele.',
    'a.weekend': 'Dikantoro di tswalwa ka mafelo a beke. Tlhopha letsatsi la tiro.',
    'a.time': 'Tlhopha nako e e nepagetseng.',
    'e.fix': 'Tsweetswee baakanya mafelo a a tshwailweng.',
    'e.rate.booking': 'Go lekilwe go dira dipeeletso go feta selekanyo. Tsweetswee leka gape moragonyana.',
    'e.active.passport': 'Setse o na le peeletso ya lokwalo-tsela e e sa ntseng e dira. E tlhole mo tsebeng ya "Tlhola maemo" kgotsa o emele go fitlha e tsamaisitswe.',
    'e.active.omang': 'Setse o na le peeletso ya Omang e e sa ntseng e dira. E tlhole mo tsebeng ya "Tlhola maemo" kgotsa o emele go fitlha e tsamaisitswe.',
    'e.slotFull': 'Nako eo e sa tswa go tlala. Tsweetswee tlhopha nako e nngwe.',
    'e.slotFullShort': 'Nako e e tletse.',
    'e.rate.status': 'Go tlhotlhomisitswe go feta selekanyo. Tsweetswee leka gape morago ga metsotso e se kae.',
    'e.status.missing': 'Tsenya nomore ya peeletso le nomore ya gago ya Omang (kgotsa ya setifikeiti sa matsalo).',
    'e.status.notFound': 'Ga go na peeletso e e tsamaelanang le nomore eo ya peeletso le nomore ya boitshupo.',
    'sms.svc.passport': 'lokwalo-tsela',
    'sms.svc.passport.renewal': 'go ntšhafatsa lokwalo-tsela',
    'sms.svc.omang': 'Omang',
    'sms.svc.omang.renewal': 'go ntšhafatsa Omang',
    'sms.received': 'Dumela {name}. Peeletso ya gago ya {svc} {ref} kwa kantorong ya {office} ka {date} {time} e amogetswe mme e a sekasekwa. Re tla go romelela SMS fa e sena go tsamaisiwa.',
    'sms.approved': 'Dumela {name}. Peeletso ya gago ya {svc} {ref} e AMOGETSWE. Ya kwa kantorong ya {office} ka {date} ka {time}. O na le malatsi a le {days} (go fitlha {deadline}) go wetsa kopo ya gago. Tshola {bring}.',
    'sms.declined': 'Dumela {name}. Peeletso ya gago ya {svc} {ref} ga e a amogelwa. Lebaka: {reason}. O ka dira peeletso e ntšhwa kwa {url}',
    'sms.completed.passport': 'Dumela {name}. Kopo ya gago ya {svc} {ref} e tsentswe kwa kantorong ya {office}. O tla itsisiwe fa lokwalo-tsela lwa gago lo siametse go tsewa.',
    'sms.completed.omang': 'Dumela {name}. Kopo ya gago ya {svc} {ref} e tsentswe kwa kantorong ya {office}. O tla itsisiwe fa Omang wa gago o siametse go tsewa.',
    'and': 'le',
    'bring.omang': 'Omang wa gago',
    'bring.current_passport': 'lokwalo-tsela lwa gago lwa jaanong',
    'bring.police_report': 'pego ya mapodise',
    'bring.damaged_passport': 'lokwalo-tsela lo lo senyegileng',
    'bring.birth_certificate': 'setifikeiti sa gago sa matsalo',
    'bring.current_omang': 'Omang wa gago wa jaanong',
    'bring.damaged_omang': 'Omang o o senyegileng',
    'bring.guardian': 'motsadi kgotsa motlhokomedi wa gago',
  },
};

/** Setswana versions of the officers' standard decline reasons (officers choose them in English). */
const declineReasonsTn = {
  'Omang details could not be verified': 'Dintlha tsa Omang ga di a kgona go netefadiwa',
  'Duplicate booking': 'Peeletso e e boeleditsweng',
  'Incomplete or incorrect information': 'Tshedimosetso e e sa felelang kgotsa e e sa nepagalang',
  'Office unavailable on the selected date': 'Kantoro ga e bulege ka letlha le o le tlhophileng',
  'Applicant must first resolve an outstanding matter with the department': 'Mokopi o tshwanetse go rarabolola kgang e e saleng teng le lefapha pele',
};

const lang = (value) => (value === 'tn' ? 'tn' : 'en');

function t(l, key, vars = {}) {
  const s = messages[lang(l)][key] ?? messages.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

function formatDate(iso, l) {
  if (!iso) return '';
  if (lang(l) !== 'tn') return formatDateEn(iso);
  const d = new Date(iso + 'T00:00:00Z');
  return `${DAYS_TN[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS_TN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function translateReason(reason, l) {
  return lang(l) === 'tn' ? declineReasonsTn[reason] || reason : reason;
}

module.exports = { t, lang, formatDate, translateReason };
