# govisaikhan.mn

GitHub Pages дээр байрладаг статик сайт. Мэдээлэл нь **Firebase** (Firestore + Storage)-д хадгалагдана.

| Хэсэг | Файл |
|---|---|
| Нийтийн хуудсууд | `index.html`, `news.html`, `projects.html`, `reels.html`, ... (`assets/app.js` нь Firestore REST-ээр уншина) |
| Админ удирдлага | `admin.html`, `assets/admin.js`, `assets/admin.css` |
| Хамгаалалтын дүрэм | `firestore.rules`, `storage.rules` |
| Facebook share хуудас | `scripts/build-share-pages.mjs`, `.github/workflows/share-pages.yml` → `n/<id>.html` |

## 1. Firebase төсөл үүсгэх

1. https://console.firebase.google.com → **Add project**.
2. **Upgrade → Blaze** (зураг, видео хадгалах Storage-д шаардлагатай; 5GB хүртэл үнэгүй).
   **Budget alert** (жишээ нь $5) тохируулж зардлаа хянаарай.
3. **Build → Firestore Database → Create database** (байршил: `asia-east2` эсвэл ойр бүс, *production mode*).
4. **Build → Storage → Get started**.
5. **Project settings → Your apps → Web (`</>`)** → апп бүртгүүлээд гарсан `firebaseConfig`-ийг
   `assets/app.js`-ийн дээд хэсгийн `FIREBASE_CONFIG`-д хуулна.

## 2. Нэвтрэлт + 2FA

1. **Build → Authentication → Get started → Sign-in method → Email/Password**-г идэвхжүүлнэ.
2. **Authentication → Settings → Upgrade to Identity Platform** (TOTP 2FA-д шаардлагатай).
3. **Authentication → Settings → Multi-factor authentication** → **TOTP**-г идэвхжүүлнэ.
   Хэрэв консол дээр TOTP сонголт харагдахгүй бол README-ийн доод хэсгийн командыг ажиллуулна.
4. **Authentication → Settings → User actions** → **Enable create (sign-up)**-г **унтраана** (гадны хүн бүртгүүлэхээс хамгаална).
5. **Authentication → Settings → Authorized domains** → `govisaikhan.mn` нэмнэ.
6. **Authentication → Users → Add user** → админы имэйл, хүчтэй нууц үг.

## 3. Хамгаалалтын дүрэм (rules)

`firestore.rules` болон `storage.rules` доторх `ADMIN_EMAIL`-ийг админы имэйлээр солиод:

- **Firestore → Rules** таб руу `firestore.rules`-ийн агуулгыг хуулж **Publish**
- **Storage → Rules** таб руу `storage.rules`-ийн агуулгыг хуулж **Publish**

(Эсвэл Firebase CLI: `firebase deploy --only firestore:rules,storage`)

Дүрэм нь зөвхөн **имэйл баталгаажсан + жагсаалтад байгаа + TOTP 2FA-аар нэвтэрсэн** хэрэглэгчид бичих эрх өгнө.
Ноорог мэдээ олон нийтэд харагдахгүй. Иргэдийн саналыг зөвхөн админ уншина.

## 4. Анх нэвтрэх

1. `https://govisaikhan.mn/admin.html` → имэйл, нууц үг.
2. Имэйл баталгаажуулах холбоос ирнэ → дарна → дахин нэвтэрнэ.
3. QR код гарна → Google Authenticator / Microsoft Authenticator-оор уншуулж, 6 оронтой кодыг оруулна.
4. Дахин нэвтэрнэ (одоо нууц үг + 2FA код асууна).

## 5. Хуучин мэдээллийг шилжүүлэх

Админ хэсгийн **Импорт** товч:
- **Мэдээ, төсөл, видео импортлох** — хуучин Google Apps Script-ээс бүгдийг Firestore руу хуулна. Дахин дарахад давхардахгүй.
- **Санал** — Google Sheet-ийн Feedback табыг *File → Download → CSV* хийгээд оруулна.

Импорт амжилттай болсныг шалгах хүртэл Google Sheet-ийг устгахгүй байх нь зөв.

## 6. Facebook share

Мэдээ бүр дээр **Хуваалцах** товч байна. Facebook JavaScript ажиллуулдаггүй тул GitHub Action 15 минут тутам
мэдээ бүрд OG tag-тай `n/<id>.html` хуудас үүсгэнэ. Шууд хуваалцах бол **Actions → Facebook share хуудас шинэчлэх → Run workflow**.

Репоны **Settings → Actions → General → Workflow permissions** → **Read and write permissions**.

## 7. GitHub Pages

**Settings → Pages → Source: Deploy from a branch → `main` / root**. `CNAME` файлд `govisaikhan.mn` тохируулагдсан.

---

### TOTP 2FA, бүртгэл хаах, домэйн — Cloud Shell-ийн нэг команд

https://shell.cloud.google.com/?project=govisaikhan-mn нээгээд доорхыг хуулж ажиллуулна:

```bash
P=govisaikhan-mn; T=$(gcloud auth print-access-token)
H=(-H "Authorization: Bearer $T" -H "Content-Type: application/json" -H "X-Goog-User-Project: $P")
# 1) Identity Platform идэвхжүүлэх
curl -s -X POST "https://identitytoolkit.googleapis.com/v2/projects/$P/identityPlatform:initializeAuth" "${H[@]}" -d '{}'
# 2) TOTP 2FA асаах, гадны бүртгэл хаах, домэйн нэмэх
curl -s -X PATCH "https://identitytoolkit.googleapis.com/admin/v2/projects/$P/config?updateMask=mfa,client.permissions.disabledUserSignup,authorizedDomains" "${H[@]}"   -d '{"mfa":{"state":"ENABLED","providerConfigs":[{"state":"ENABLED","totpProviderConfig":{"adjacentIntervals":1}}]},
       "client":{"permissions":{"disabledUserSignup":true}},
       "authorizedDomains":["localhost","govisaikhan-mn.firebaseapp.com","govisaikhan-mn.web.app","govisaikhan.mn","www.govisaikhan.mn"]}'
```
