# ufh-design · מתכנן חימום תת־רצפתי

כלי בדפדפן לתכנון מערכת חימום תת־רצפתי מבוססת מים, ישירות על תוכנית הבית.

**האתר:** https://moadi1987-eng.github.io/ufh-design/

## מה הכלי עושה

1. טוען תוכנית מקובץ DWG, DXF או PDF וקטורי.
2. מזהה שכבת קירות, קומות וקנה מידה.
3. מזהה חדרים, אזורים בחלל פתוח ומעברים, ומאפשר לתקן ידנית.
4. מסמן אזורים חסומים (מטבח, ארונות, אמבטיה, מדרגות).
5. מציע מיקום לסעפת, כולל פיצול לשתי סעפות מעל 12 מעגלים.
6. פורס מעגלי Bypass לאורך הקירות החיצוניים.
7. מחלק למעגלים, משרטט צנרת מעבר וספירלות, ובודק אורכים.

קובצי התוכנית נקראים בדפדפן. הפרויקטים נשמרים בדפדפן של המכשיר, ואפשר לייצא אותם לקובץ גיבוי.

**שמירה משותפת:** בשלב "ייבוא" אפשר לחבר את האפליקציה למאגר פרטי ב־GitHub בעזרת קוד גישה. אז כל הפרויקטים נשמרים במאגר הזה (`index.json`, `projects/`, `geo/`), וכל מי שמחזיק בקוד רואה את אותה רשימה. קוד הגישה נשמר רק בדפדפן של המשתמש.

## מבנה המאגר

| נתיב | תוכן |
| --- | --- |
| `index.html` | האפליקציה כולה בקובץ אחד. זה מה ש־GitHub Pages מגיש |
| `src/core.js` | הלוגיקה: קריאת DXF, זיהוי חדרים, סעפות, מסלולי צנרת |
| `src/ui.js`, `src/style.css`, `src/body.html` | הממשק |
| `src/build.py` | בונה את `index.html` מהקבצים שב־`src/` וב־`vendor/` |
| `vendor/` | קורא ה־DWG (LibreDWG ב־WebAssembly) |

בנייה מחדש: `python3 src/build.py "מספר גרסה"`.

## רישיון

הקוד מופץ ברישיון GPL-3.0-or-later (ראו `LICENSE`), כי האפליקציה משלבת את LibreDWG.
קורא ה־PDF הוא pdf.js (Apache-2.0), והוא נטען מ־jsDelivr רק כשמעלים קובץ PDF.

---

A browser tool for designing hydronic underfloor heating directly on a house plan (DWG, DXF or vector PDF): room detection, manifold placement, perimeter bypass loops, loop lengths and pipe routing. Everything runs in the browser. Licensed under GPL-3.0-or-later.
