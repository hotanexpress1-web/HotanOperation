// محافظات مصر — الاسم العربي للعرض + أسماء البحث في قاعدة أماكن فيسبوك (بنجيب الـ key الحقيقي وقت الحفظ/النشر)
const GOVS = [
  { id: 'cairo', ar: 'القاهرة', q: ['Cairo', 'Al Qahirah'] },
  { id: 'giza', ar: 'الجيزة', q: ['Giza', 'Al Jizah'] },
  { id: 'alexandria', ar: 'الإسكندرية', q: ['Alexandria', 'Al Iskandariyah'] },
  { id: 'qalyubia', ar: 'القليوبية', q: ['Qalyubia', 'Al Qalyubiyah', 'Qalyubiyya'] },
  { id: 'sharqia', ar: 'الشرقية', q: ['Sharqia', 'Ash Sharqiyah', 'Al Sharqia'] },
  { id: 'dakahlia', ar: 'الدقهلية', q: ['Dakahlia', 'Ad Daqahliyah'] },
  { id: 'gharbia', ar: 'الغربية', q: ['Gharbia', 'Al Gharbiyah'] },
  { id: 'monufia', ar: 'المنوفية', q: ['Monufia', 'Al Minufiyah', 'Menofia'] },
  { id: 'beheira', ar: 'البحيرة', q: ['Beheira', 'Al Buhayrah'] },
  { id: 'kafr_el_sheikh', ar: 'كفر الشيخ', q: ['Kafr el-Sheikh', 'Kafr ash Shaykh', 'Kafr El Sheikh'] },
  { id: 'damietta', ar: 'دمياط', q: ['Damietta', 'Dumyat'] },
  { id: 'port_said', ar: 'بورسعيد', q: ['Port Said', 'Bur Said'] },
  { id: 'ismailia', ar: 'الإسماعيلية', q: ['Ismailia', 'Al Ismailiyah'] },
  { id: 'suez', ar: 'السويس', q: ['Suez', 'As Suways'] },
  { id: 'faiyum', ar: 'الفيوم', q: ['Faiyum', 'Fayoum', 'Al Fayyum'] },
  { id: 'beni_suef', ar: 'بني سويف', q: ['Beni Suef', 'Bani Suwayf'] },
  { id: 'minya', ar: 'المنيا', q: ['Minya', 'Al Minya'] },
  { id: 'asyut', ar: 'أسيوط', q: ['Asyut', 'Assiut'] },
  { id: 'sohag', ar: 'سوهاج', q: ['Sohag', 'Suhaj'] },
  { id: 'qena', ar: 'قنا', q: ['Qena', 'Qina'] },
  { id: 'luxor', ar: 'الأقصر', q: ['Luxor', 'Al Uqsur'] },
  { id: 'aswan', ar: 'أسوان', q: ['Aswan'] },
  { id: 'red_sea', ar: 'البحر الأحمر', q: ['Red Sea', 'Al Bahr al Ahmar'] },
  { id: 'new_valley', ar: 'الوادي الجديد', q: ['New Valley', 'Al Wadi al Jadid'] },
  { id: 'matruh', ar: 'مطروح', q: ['Matruh', 'Marsa Matruh'] },
  { id: 'north_sinai', ar: 'شمال سيناء', q: ['North Sinai', 'Shamal Sina'] },
  { id: 'south_sinai', ar: 'جنوب سيناء', q: ['South Sinai', 'Janub Sina'] },
];
const BY_ID = new Map(GOVS.map((g) => [g.id, g]));
const list = (json) => { try { const a = JSON.parse(json || '[]'); return Array.isArray(a) ? a.filter((x) => BY_ID.has(x)) : []; } catch { return []; } };
const names = (ids) => ids.map((id) => BY_ID.get(id)?.ar).filter(Boolean);

module.exports = { GOVS, BY_ID, list, names };
