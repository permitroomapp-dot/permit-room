Permit Room — Pay Worker (Cloudflare) సెటప్ గైడ్  ·  v1.0 (యాప్ v5.6.0)
==========================================================================

ఇది ఎందుకు?
-----------
• వెబ్ పేజీ నుంచి మనమే తయారు చేసిన upi://pay లింక్‌ను PhonePe / GPay "declined for security reasons" అని ఆపుతాయి.
  మొత్తంతో సహా ఏ UPI యాప్ అయినా ఒప్పుకునేది — PhonePe / బ్యాంక్ సంతకం చేసిన "Dynamic QR" మాత్రమే.
• ఆ Dynamic QR తయారు చేయడానికి PhonePe ఇచ్చే "Salt Key" రహస్యం. అది బ్రౌజర్‌లో / యాప్‌లో ఉంచకూడదు.
  ఈ చిన్న సర్వర్ (Cloudflare Worker) మాత్రమే దాన్ని ఎన్‌క్రిప్ట్ చేసి ఉంచుతుంది.
• Razorpay అవసరం లేదు. Razorpay మద్యం వ్యాపారాలను అనుమతించదు — దాన్ని వాడవద్దు.

రెండు పనులు చేస్తుంది
----------------------
1) షాప్ బిల్లులు → PhonePe Dynamic QR (In-store / ఆఫ్‌లైన్ ఇంటిగ్రేషన్)
   - కస్టమర్ ఏ UPI యాప్‌తో స్కాన్ చేసినా బిల్ మొత్తం ఆటోగా వస్తుంది
   - డబ్బు పడగానే యాప్ తనంతట తానే "చెల్లింపు అయింది" (UTR చూడక్కర్లేదు)
   - కస్టమర్ మెనూ ఆర్డర్లకు కస్టమర్ ఫోన్‌లోనే "₹ చెల్లించు" బటన్
   - PhonePe నియమాల్లో మద్యం నిషేధం "ఆన్‌లైన్ మర్చంట్లకు మాత్రమే" — కౌంటర్ దగ్గర చెల్లించే ఆఫ్‌లైన్ షాప్ ఇది
2) యాప్ డెవలపర్ ఆదాయం: స్టాఫ్ స్లాట్ ₹49 → PhonePe Payment Gateway (మీ సాఫ్ట్‌వేర్ సర్వీస్ కోసం)
   - బ్రౌజర్‌లో PhonePe పేమెంట్ పేజీ (UPI / కార్డ్) → చెల్లించగానే స్లాట్ +30 రోజులు ఆటోమేటిక్ (అడ్మిన్ అప్రూవల్ లేదు)
   - వెబ్‌హుక్ ఉంది కాబట్టి కస్టమర్ బ్రౌజర్ మూసేసినా స్లాట్ యాక్టివ్ అవుతుంది; ఒకే చెల్లింపుకు రెండుసార్లు రోజులు రావు

మీకు కావాల్సినవి
-----------------
A) Cloudflare ఖాతా (ఉచితం) — https://dash.cloudflare.com
B) Node.js ఉన్న కంప్యూటర్ (wrangler కోసం) — https://nodejs.org
C) షాప్ కోసం: PhonePe Business ఆఫ్‌లైన్ మర్చంట్ ఖాతా + PhonePe నుంచి "In-store / Dynamic QR integration" ఆధారాలు
   (Merchant ID, Salt Key, Salt Index, Store ID; ఐచ్ఛికం: Terminal ID, Provider ID)
   - PhonePe సేల్స్ / సపోర్ట్‌ను అడగండి: "billing software integration — Dynamic QR (DQR) + Check Status API"
   - బిల్లింగ్ సాఫ్ట్‌వేర్ కంపెనీగా మీరే చేరాలంటే: PhonePe Offline Partner Program
     https://www.phonepe.com/business-solutions/offline-merchant/partner-program/
   - డాక్స్: https://developer.phonepe.com/offline-integration
D) ₹49 స్లాట్ కోసం (ఐచ్ఛికం): PhonePe Payment Gateway ఖాతా (మీ పేరు / సాఫ్ట్‌వేర్ వ్యాపారం మీద)
   - https://business.phonepe.com → Developer Settings → Client ID, Client Secret, Client Version
   - Webhook: URL = https://<మీ-worker>.workers.dev/v1/pg/webhook , username / password మీరే పెట్టండి
   - డాక్స్: https://developer.phonepe.com/payment-gateway

దశలు (ఒక్కసారి, ~20 నిమిషాలు)
-------------------------------
1. ఈ worker ఫోల్డర్‌ను కంప్యూటర్‌లోకి కాపీ చేసి టెర్మినల్ తెరవండి:
     npx wrangler login
     npx wrangler kv namespace create PRK
   వచ్చిన id ను wrangler.toml లో "PUT_YOUR_KV_ID_HERE" దగ్గర పేస్ట్ చేయండి.
2. Firebase లో "రోబో" యూజర్ (స్లాట్ రోజులు పెంచడానికి మాత్రమే):
   Firebase Console → Authentication → Add user → ఉదా: robot@మీడొమైన్ + బలమైన పాస్‌వర్డ్
   ఆ యూజర్ UID ను కాపీ చేసి → Realtime Database → admins → <UID> = true
3. రహస్యాలు (ఒక్కొక్కటి అడుగుతుంది — కోడ్‌లో / GitHub లో ఎప్పుడూ పెట్టవద్దు):
     npx wrangler secret put MASTER_KEY        ← openssl rand -base64 32 తో వచ్చింది (లేదా 32 బైట్ల base64)
     npx wrangler secret put FB_DB             ← https://permit-room-pos-default-rtdb.asia-southeast1.firebasedatabase.app
     npx wrangler secret put FB_API_KEY        ← platform.json లోని apiKey
     npx wrangler secret put ROBOT_EMAIL
     npx wrangler secret put ROBOT_PASS
   (₹49 స్లాట్ ఆన్‌లైన్ కావాలంటే మాత్రమే:)
     npx wrangler secret put PG_CLIENT_ID
     npx wrangler secret put PG_CLIENT_SECRET
     npx wrangler secret put PG_CLIENT_VERSION
     npx wrangler secret put PG_WH_USER
     npx wrangler secret put PG_WH_PASS
   ⚠️ MASTER_KEY ఒక్కసారి పెట్టాక మార్చవద్దు — మారిస్తే షాపులు PhonePe ను మళ్లీ కనెక్ట్ చేయాలి.
4. డిప్లాయ్:
     npx wrangler deploy
   వచ్చే URL (ఉదా: https://permit-room-pay.<మీపేరు>.workers.dev) ను బ్రౌజర్‌లో /v1/health తో తెరవండి →
   {"ok":true,"dq":true,"pg":true,...} రావాలి.
5. యాప్‌కు చెప్పండి: platform.json లో
     "payApi": "https://permit-room-pay.<మీపేరు>.workers.dev"
   జోడించి GitHub / సైట్‌లో అప్‌లోడ్ చేయండి.
6. Firebase రూల్స్: కొత్త firebase-rules.json ను మళ్లీ పేస్ట్ చేసి Publish (pr/pay, seal, sy/nq, admin/dry కొత్తవి).
7. షాప్ ఓనర్: యాప్ → వ్యాపారం → "📲 PhonePe ఆటో QR" → Merchant ID / Salt Key / Salt Index / Store ID → 🔐 కనెక్ట్.
   Salt Key ఫోన్‌లో ఉండదు; సర్వర్‌లో AES-GCM ఎన్‌క్రిప్షన్‌తో.
   మొదట "టెస్ట్ (UAT) మాత్రమే" టిక్ చేసి PhonePe టెస్ట్ ఆధారాలతో ప్రయత్నించండి.

ఖర్చు / పరిమితులు
-----------------
• Cloudflare Workers Free: రోజుకు 1,00,000 రిక్వెస్ట్‌లు; KV Free: రోజుకు 1,00,000 రీడ్స్ / 1,000 రైట్స్.
  ఒక UPI బిల్ ≈ 1 QR + 20–40 స్టేటస్ చెక్‌లు. రోజుకు ~2,000 UPI బిల్లుల వరకు ఉచితం.
  ఎక్కువైతే Workers Paid ($5/నెల, నెలకు 1 కోటి రిక్వెస్ట్‌లు).
• ఈ Worker సర్వర్ ఆధారాలు ప్రతి 10 నిమిషాలకు ఒక్కసారి మాత్రమే KV నుంచి చదువుతుంది (మెమరీ కాష్).
• రేట్ లిమిట్: షాప్‌కు నిమిషానికి 90 QRలు — దుర్వినియోగం ఆపడానికి. Cloudflare WAF రూల్స్ కూడా పెట్టొచ్చు.

ఏది పరీక్షించాం / ఏది ఇంకా కాదు (నిజాయితీగా)
---------------------------------------------
✅ మాక్ PhonePe సర్వర్‌తో పూర్తిగా: సంతకం (X-VERIFY = SHA256(base64 + path + saltKey) + ### + index), QR తయారీ,
   స్టేటస్, మొత్తం సరిపోలిక, వేరే షాప్ ఓనర్‌ను ఆపడం, PG చెక్అవుట్, వెబ్‌హుక్, రెండుసార్లు రోజులు రాకుండా.
❌ నిజమైన PhonePe తో ఇంకా కాదు — PhonePe ఇచ్చే UAT ఆధారాలతో మొదట టెస్ట్ చేయండి. PhonePe API లో మార్పులు ఉంటే
   pay-worker.js లోని dqCreate / dqStatus మాత్రమే మార్చాలి.
