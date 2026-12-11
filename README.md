# govisaikhan.mn

GitHub Pages дээр байрладаг статик сайт. Бүрэн **үнэгүй** ажиллана:

| Юу | Хаана | Төлбөр |
|---|---|---|
| Мэдээ, төсөл, видео, санал | Firebase Firestore (`govisaikhan-mn`, Spark багц) | Үнэгүй |
| Админ нэвтрэлт + 2FA | Firebase Authentication (TOTP) | Үнэгүй |
| Зураг, видео файл | Энэ репоны `media/` хавтас → GitHub Pages | Үнэгүй |

| Хэсэг | Файл |
|---|---|
| Нийтийн хуудсууд | `index.html`, `news.html`, `projects.html`, ... (`assets/app.js` нь Firestore REST-ээр уншина) |
| Админ удирдлага | `admin.html`, `assets/admin.js`, `assets/admin.css` |
| Хамгаалалтын дүрэм | `firestore.rules` |
| Facebook share хуудас | `scripts/build-share-pages.mjs`, `.github/workflows/share-pages.yml` → `n/<id>.html` |

## Админ хэрэглэх

1. `https://govisaikhan.mn/admin.html` → имэйл, нууц үг → Authenticator аппын 6 оронтой код.
   - Анх удаа: имэйлээ бичээд **Нууц үг тохируулах** дарж имэйлээр ирсэн холбоосоор нууц үгээ тохируулна.
     Нэвтэрмэгц QR код гарна → Google Authenticator / Microsoft Authenticator-оор уншуулна.
2. **Тохиргоо** → GitHub fine-grained токен (зөвхөн `govisaikhan/govisaikhan`, *Contents: Read and write*).
   Зураг, видео байршуулахад хэрэгтэй. Токен Firestore-д хадгалагдах ба зөвхөн 2FA-тай админ уншина.
3. **Импорт** → хуучин Google Sheets-ийн мэдээ, төсөл, видеог Firestore руу хуулна (дахин дарахад давхардахгүй).
   Саналуудыг Sheet-ээс *File → Download → CSV* хийж оруулна.

Шинээр байршуулсан зураг сайт дээр ~1 минутын дараа харагдана (GitHub Pages шинэчлэгдэх хугацаа).
Видео 25MB хүртэл; түүнээс том бол YouTube / Facebook-т байршуулаад холбоосыг нь оруулна.

## Хамгаалалт

- `firestore.rules`: зөвхөн **имэйл баталгаажсан + жагсаалтад байгаа + TOTP 2FA-аар нэвтэрсэн** хэрэглэгч бичнэ.
  Ноорог мэдээ олон нийтэд харагдахгүй; санал болон `config/` зөвхөн админд.
- Админ нэмэх: `firestore.rules` доторх `request.auth.token.email in [...]` жагсаалтад имэйл нэмээд
  `firebase deploy --only firestore:rules`, мөн Firebase Console → Authentication → Users → Add user.
- Гадны хүн бүртгүүлэх боломжгүй (sign-up хаалттай).

## Facebook share

Мэдээ бүр дээр **Хуваалцах** товч байна. GitHub Action 15 минут тутам мэдээ бүрд OG tag-тай `n/<id>.html` үүсгэнэ.
Шууд хуваалцах бол **Actions → Facebook share хуудас шинэчлэх → Run workflow**.
Репоны **Settings → Actions → General → Workflow permissions** → **Read and write permissions** байх ёстой.

## GitHub Pages

**Settings → Pages → Source: Deploy from a branch → `main` / root**. `CNAME` файлд `govisaikhan.mn` тохируулагдсан.

## Firebase тохиргоо (лавлагаа)

Төсөл `govisaikhan-mn` дээр дараах тохиргоо хийгдсэн. Шинэ төсөлд дахин хийх бол
https://shell.cloud.google.com/?project=PROJECT_ID дээр:

```bash
P=govisaikhan-mn; T=$(gcloud auth print-access-token)
H=(-H "Authorization: Bearer $T" -H "Content-Type: application/json" -H "X-Goog-User-Project: $P")
curl -s -X POST "https://identitytoolkit.googleapis.com/v2/projects/$P/identityPlatform:initializeAuth" "${H[@]}" -d '{}'
curl -s -X PATCH "https://identitytoolkit.googleapis.com/admin/v2/projects/$P/config?updateMask=mfa,client.permissions.disabledUserSignup,authorizedDomains" "${H[@]}" \
  -d '{"mfa":{"state":"ENABLED","providerConfigs":[{"state":"ENABLED","totpProviderConfig":{"adjacentIntervals":1}}]},
       "client":{"permissions":{"disabledUserSignup":true}},
       "authorizedDomains":["localhost","govisaikhan-mn.firebaseapp.com","govisaikhan-mn.web.app","govisaikhan.mn","www.govisaikhan.mn"]}'
```
