# SwiftBath Twilio ↔ Telegram Bridge — Setup

## How it works
- Customer texts your Twilio number
- Message appears in your Telegram as "📱 SwiftBath Oakville Lead"
- You reply to that message in Telegram → customer gets it from your Twilio number

---

## Step 1 — Get your Telegram Chat ID
1. Message your bot @SB_Messaging_Bot anything (e.g. "hi")
2. Visit this URL in your browser:
   https://api.telegram.org/bot8528504667:AAECAau_G9e_jG_Uwx9Paq4bfqSEknQ28Tk/getUpdates
3. Find "chat" → "id" in the response — that's your TELEGRAM_CHAT_ID
4. Paste it into index.js

---

## Step 2 — Deploy to Render (free)
1. Push this folder to a GitHub repo
2. Go to render.com → New → Web Service → connect repo
3. Build command: npm install
4. Start command: node index.js
5. Deploy — Render gives you a public URL like https://swiftbath-bridge.onrender.com

---

## Step 3 — Set Twilio webhook
1. Twilio Console → Phone Numbers → (647) 930-8562
2. "A message comes in" → Webhook → https://swiftbath-bridge.onrender.com/sms
3. Save

---

## Step 4 — Set Telegram webhook
Run this URL in your browser once (replace YOUR_RENDER_URL):
https://api.telegram.org/bot8528504667:AAECAau_G9e_jG_Uwx9Paq4bfqSEknQ28Tk/setWebhook?url=https://YOUR_RENDER_URL/telegram

---

## Step 5 — Swap credentials
After regenerating your Twilio auth token and Telegram bot token via BotFather (/revoke),
replace the values at the top of index.js.

---

## To reply to a customer
Simply reply to the forwarded message in Telegram.
The bot will confirm with ✅ Sent to +1xxxxxxxxxx when it goes through.
