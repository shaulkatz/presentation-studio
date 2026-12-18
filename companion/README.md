# שרת מלווה מקומי לסטודיו המצגות

השרת הזה מאפשר לסטודיו המצגות, שהוא דף אינטרנט סטטי, ליצור איורים
דרך Codex CLI שמותקן על המחשב שלכם ומחובר למנוי ChatGPT.
אין צורך במפתח OpenAI API ואין עלות נוספת מעבר למנוי.

השרת גם מעביר בקשות Cloudflare Workers AI, כי הדפדפן חוסם קריאה
ישירה ל־`api.cloudflare.com` בגלל CORS.

## הפעלה ב־Windows

1. ודאו שמותקנים:
   - Node.js 18 ומעלה
   - Codex CLI, מחובר למנוי. אם צריך, הריצו פעם אחת `codex login`.
2. הריצו `start-companion.bat` מתוך תיקיית `companion`.
3. השאירו את חלון הפקודה פתוח בזמן בניית מצגות.
4. בסטודיו, בבנייה חכמה, בחרו:
   **איורים חינמיים: Codex מקומי, גיבוי Cloudflare**
5. אפשר ללחוץ **בדוק שרת מקומי** כדי לוודא שהכול מוכן.

השרת מאזין רק ל־`127.0.0.1:17321`, כלומר רק מהמחשב עצמו.
הוא מקבל בקשות רק מהאתר `https://shaulkatz.github.io`, מדף מקומי
`file://`, ומשרת פיתוח מקומי.

## הפעלה אוטומטית עם Windows

כדי לא להפעיל את השרת ידנית בכל פעם:

1. הריצו פעם אחת את `install-autostart.bat` מתוך תיקיית `companion`.
2. הקובץ יוצר קיצור דרך בשם `Presentation Studio Companion`
   בתיקיית ה־Startup של המשתמש שלכם ב־Windows.
3. מעכשיו, בכל התחברות ל־Windows, השרת יעלה לבד, ממוזער לשורת
   המשימות. אם הוא לא רץ בזמן ההתקנה, ההתקנה גם תפעיל אותו מיד.

שימו לב:

- השאירו את תיקיית `companion` במקום שבו היא נמצאת. אם תעבירו
  אותה למקום אחר, הריצו שוב את `install-autostart.bat` מהמיקום החדש.
- החלון הממוזער צריך להישאר פתוח בזמן העבודה. סגירתו עוצרת את השרת.
- כדי לבטל את ההפעלה האוטומטית, הריצו את `uninstall-autostart.bat`.
  הוא מסיר את קיצור הדרך מתיקיית ה־Startup, אבל לא עוצר שרת שכבר רץ.
  כדי לעצור שרת רץ, סגרו את החלון הממוזער שלו או לחצו בו Ctrl+C.

## הפעלה ידנית

```bash
node companion/server.js
```

משתני סביבה אופציונליים:

- `CODEX_PATH`: נתיב מלא ל־Codex CLI אם הוא לא ב־PATH.
- `PRESENTATION_STUDIO_COMPANION_PORT`: פורט אחר במקום 17321.
- `PRESENTATION_STUDIO_CODEX_TIMEOUT_MS`: זמן מרבי לאיור אחד.
- `PRESENTATION_STUDIO_ALLOWED_ORIGINS`: מקורות נוספים, מופרדים בפסיק.

## איך Codex יוצר את האיור

השרת מריץ לכל שקף:

```text
codex exec --skip-git-repo-check --sandbox workspace-write \
  --enable image_generation -
```

הפרומפט עובר ב־stdin. השרת אוסף את התמונה מתיקיית העבודה הזמנית,
מ־`~/.codex/generated_images/<session-id>`, או מה־rollout של הסשן,
ומחזיר אותה לסטודיו כ־base64. איור ב־Codex יכול לקחת דקה או יותר,
לכן מצגת ארוכה תיקח זמן. אם Codex לא מותקן, לא מחובר, המכסה נגמרה
או יצירת התמונות כבויה, הסטודיו עובר אוטומטית ל־Cloudflare.

## גיבוי Cloudflare חינמי

1. פתחו חשבון חינמי ב־https://dash.cloudflare.com/sign-up
2. היכנסו ל־Workers AI.
3. בחרו **Use REST API**.
4. בחרו **Create a Workers AI API Token** ואשרו.
5. העתיקו את **Account ID** ואת הטוקן להגדרות הבנייה החכמה בסטודיו.

הטוקן נשמר רק ב־localStorage בדפדפן. כשהשרת המקומי פועל, הוא מעביר
את הבקשה ל־Cloudflare כדי לעקוף את חסימת ה־CORS של הדפדפן.

ברירת המחדל היא FLUX.1 schnell, שנותן הכי הרבה איורים מהמכסה
היומית החינמית. אפשר לבחור FLUX.2 klein או Leonardo Phoenix לאיכות
גבוהה יותר, במחיר פחות איורים ביום.

## Worker Proxy אופציונלי

אם השרת המקומי סגור ואתם רוצים ש־Cloudflare יעבוד גם מהטלפון,
אפשר לפרוס את `cloudflare-worker.js` כ־Cloudflare Worker עם חיבור
AI בשם `AI`, ולהדביק את כתובת ה־Worker בהגדרות הסטודיו.
יש דוגמת הגדרות ב־`wrangler.toml.example`.

במצב הזה לא צריך Account ID וטוקן במערכת, כי ה־Worker משתמש
בחיבור ה־AI של החשבון שלכם. שימו לב שכל מי שמכיר את כתובת ה־Worker
יכול לנסות להשתמש במכסה שלו, לכן אל תפרסמו אותה בפומבי.

## פתרון תקלות

- **השרת המקומי לא פועל:** הריצו שוב את `start-companion.bat`,
  או התקינו הפעלה אוטומטית עם `install-autostart.bat`.
- **Codex לא נמצא:** בדקו ש־`codex --version` עובד, או הגדירו `CODEX_PATH`.
- **Codex לא מחובר:** הריצו `codex login`.
- **אין יצירת תמונות:** עדכנו את Codex CLI ובדקו ש־`image_generation`
  מופיע ב־`codex features list`.
- **Cloudflare לא התקבל:** בדקו Account ID וטוקן עם הרשאת Workers AI.
- **המכסה נגמרה:** מכסת Cloudflare מתחדשת בחצות UTC. מכסת Codex
  תלויה במנוי ChatGPT.
