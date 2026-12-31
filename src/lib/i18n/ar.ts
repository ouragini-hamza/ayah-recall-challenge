/** Arabic copy of the learning features (mistake review, levels, weak spots), shown in Arabic like the live round. */
export const ar = {
  review: {
    confirm: "أخطأت",
    cancel: "قرأتُها صحيحة",
    revealed: "كشفتَها بزرّ المساعدة، فتُحتسب خطأ.",
    hint: "مرّر على الكلمة الحمراء أو المسها لتأكيد الخطأ أو إلغائه.",
    count: "أخطاء: {count}",
    removedCount: "ملغاة: {count}",
    confirmedCount: "أخطاء مؤكدة: {count}",
  },
  levels: {
    title: "المستوى",
    names: { easy: "سهل", medium: "متوسط", hard: "صعب", expert: "خبير" },
    hints: {
      easy: "تظهر 5 كلمات من البداية، وكشف الكلمة مسموح",
      medium: "تظهر 3 كلمات، وكشف الكلمة مسموح",
      hard: "تظهر كلمة واحدة، وكشف الكلمة مرة واحدة",
      expert: "لا كلمات، رقم الآية فقط، وكشف الكلمة ممنوع",
    },
    ayahPrompt: "ابدأ من الآية {number}",
    revealNext: "كشف الكلمة التالية",
    revealOnce: "كشف كلمة (مرة واحدة)",
    revealUsed: "استُعمل الكشف",
    revealForbidden: "الكشف ممنوع",
  },
  weak: {
    onlyTitle: "اختبار على أخطائي فقط",
    onlyHint: "مواضع أكدتَ فيها خطأ في هذا النطاق: {count}",
    none: "لا أخطاء مؤكدة في هذا النطاق بعد.",
    title: "نقاط ضعفك",
    body: "تُعدّ الآية متقنة بعد قراءتها صحيحة مرتين متباعدتين (يوم تقريبًا بينهما).",
    mistakes: "مرات الخطأ: {count}",
    clean: "قراءة صحيحة: {count} من 2",
    export: "تنزيل قرارات المراجعة (JSON)",
    nothingLeft: "لم يبقَ خطأ للتدرّب عليه في هذا النطاق.",
  },
};
