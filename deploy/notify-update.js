// رسايل تليجرام للتحديث الأوتوماتيك — بيشغّلها deploy/update.sh (كمستخدم adsmgr)
//   node deploy/notify-update.js start   <old> <new> <commits-file>
//   node deploy/notify-update.js waiting <old> <new> <commits-file> [سبب]
//   node deploy/notify-update.js done    <old> <new> <commits-file>
//   node deploy/notify-update.js failed  <old> <new> <commits-file>
// commits-file: ناتج git log (update.sh بيكتبه كـ root لأن المستخدم adsmgr ميقدرش يقرا الريبو)
// أي خطأ هنا مبيوقفش التحديث: بيطبع الخطأ ويخرج بـ 0
require('../src/env');
const fs = require('fs');

const [, , stage, oldRev = '', newRev = '', file = '', reason = ''] = process.argv;
const short = (r) => String(r).slice(0, 7);

function readCommits() {
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch {}
  // الشكل: كل commit بيبدأ بسطر "@@@ <subject>" وبعده الـ body، وفي الآخر "### FILES" وأسماء الملفات
  const [log, files = ''] = raw.split('\n### FILES\n');
  const commits = log.split('\n@@@ ').map((c) => c.replace(/^@@@ /, '').trim()).filter(Boolean).map((c) => {
    const [subject, ...body] = c.split('\n');
    const clean = body.filter((l) => !/^(Co-Authored-By|Claude-Session|Signed-off-by):/i.test(l.trim())).join('\n').trim();
    return { subject: subject.trim(), body: clean };
  });
  return { commits, files: files.split('\n').map((f) => f.trim()).filter(Boolean) };
}

// Claude بيلخص التعديلات بالعامية لصاحب المشروع (مش مبرمج) — لو فشل بنبعت عناوين الـ commits زي ما هي
async function explain(commits, files) {
  const plain = commits.map((c) => `• ${c.subject}`).join('\n');
  try {
    const claude = require('../src/clients/claude');
    const text = await Promise.race([
      claude.ask({
        maxTokens: 900,
        system: 'إنت بتشرح لصاحب مشروع إعلانات مصري (مش مبرمج) التحديث اللي نزل على لوحة إدارة الإعلانات بتاعته. اكتب بالعامية المصرية، نقط قصيرة تبدأ بـ «•»، كل نقطة: إيه اللي اتغير وإزاي هيحس بيه أو يستخدمه في اللوحة أو التليجرام. من غير مصطلحات برمجة ولا أسماء ملفات ولا مقدمة ولا خاتمة. لو فيه تعديلات داخلية مالهاش أثر عليه اجمعها في نقطة واحدة «تحسينات داخلية». بحد أقصى ٦ نقط.',
        messages: [{ role: 'user', content: `التعديلات (عنوان كل commit وتفاصيله):\n${commits.map((c) => `- ${c.subject}${c.body ? `\n  ${c.body.slice(0, 1200).replace(/\n/g, '\n  ')}` : ''}`).join('\n')}\n\nالملفات اللي اتغيرت: ${files.slice(0, 40).join(', ')}` }],
      }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 45000)),
    ]);
    return String(text || '').trim() || plain;
  } catch (e) {
    console.error('شرح Claude: ' + e.message);
    return plain;
  }
}

(async () => {
  const telegram = require('../src/clients/telegram');
  const send = (t) => telegram.send(t, { cat: 'updates' });
  const { commits, files } = readCommits();
  const n = commits.length;
  let version = '';
  try { version = fs.readFileSync(require('path').join(__dirname, '..', 'VERSION'), 'utf8').trim(); } catch {}

  if (stage === 'start') {
    await send(`🔄 فيه تحديث بينزل دلوقتي${n ? ` (${n} تعديل)` : ''}\n⏳ اللوحة هتقف حوالي دقيقة وترجع لوحدها — هبعتلك أول ما يخلص.\n🔖 ${short(oldRev)} ← ${short(newRev)}`);
  } else if (stage === 'waiting') {
    await send(`⏸ فيه تحديث جديد مستني${reason ? ` — ${reason}` : ' — فيه نشر أو توليد شغال دلوقتي'}.\nهينزل لوحده أول ما الشغل ده يخلص.`);
  } else if (stage === 'done') {
    const what = n ? await explain(commits, files) : '';
    await send(`✅ التحديث خلص واللوحة شغالة\n🔖 النسخة: ${version || short(newRev)}${what ? `\n\n📝 التحديث كان عبارة عن:\n${what}` : ''}`);
  } else if (stage === 'failed') {
    await send(`❌ التحديث الجديد مشتغلش — رجعت اللوحة للنسخة القديمة (${short(oldRev)}) وهي شغالة عادي.\nالتحديث ده (${short(newRev)}) مش هيتجرب تاني لحد ما ييجي تصليح.${n ? `\n\nكان فيه:\n${commits.map((c) => `• ${c.subject}`).join('\n')}` : ''}`);
  }
})().catch((e) => console.error('رسالة التحديث: ' + e.message)).finally(() => setTimeout(() => process.exit(0), 200));
