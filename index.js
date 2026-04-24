const express = require('express');
const twilio = require('twilio');
const axios = require('axios');

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN  = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_NUMBER      = process.env.TWILIO_NUMBER      || '+16479308562';
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID   = process.env.TELEGRAM_CHAT_ID;

const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);

// Maps Telegram message ID -> customer phone number
const conversations = {};

// ── Incoming SMS from customer → forward to Telegram ──
app.post('/sms', async (req, res) => {
  const from = req.body.From;
  const body = req.body.Body;

  const text = `📱 *SwiftBath Oakville Lead*\nFrom: ${from}\n\n${body}`;

  try {
    const response = await axios.post(
      `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
      { chat_id: TELEGRAM_CHAT_ID, text, parse_mode: 'Markdown' }
    );
    // Store which customer this Telegram message corresponds to
    conversations[response.data.result.message_id] = from;
  } catch (err) {
    console.error('Telegram send error:', err.message);
  }

  // Empty TwiML response — don't send an auto-reply to customer
  res.type('text/xml').send('<Response></Response>');
});

// ── Reply in Telegram → send SMS back to customer ──
app.post('/telegram', async (req, res) => {
  const update = req.body;

  if (update.message && update.message.text) {
    const text     = update.message.text;
    const replyTo  = update.message.reply_to_message;

    // Ignore bot commands
    if (text.startsWith('/')) return res.sendStatus(200);

    // Figure out who to reply to
    let toNumber = null;
    if (replyTo && conversations[replyTo.message_id]) {
      toNumber = conversations[replyTo.message_id];
    } else {
      // Fall back to most recent sender
      const latest = Object.values(conversations).pop();
      toNumber = latest || null;
    }

    if (toNumber) {
      try {
        await client.messages.create({
          body: text,
          from: TWILIO_NUMBER,
          to: toNumber
        });
        await axios.post(
          `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
          { chat_id: TELEGRAM_CHAT_ID, text: `✅ Sent to ${toNumber}` }
        );
      } catch (err) {
        console.error('Twilio send error:', err.message);
        await axios.post(
          `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
          { chat_id: TELEGRAM_CHAT_ID, text: `❌ Failed to send: ${err.message}` }
        );
      }
    } else {
      await axios.post(
        `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
        { chat_id: TELEGRAM_CHAT_ID, text: '⚠️ No customer to reply to. Reply to a forwarded message.' }
      );
    }
  }

  res.sendStatus(200);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`SwiftBath bridge running on port ${PORT}`));
