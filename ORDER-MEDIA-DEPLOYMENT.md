# Manual order remarks and attachments

## What changed

- New/Edit order → Design → Customer remark: typed remarks, optional browser dictation (English/Hindi/Telugu), microphone recording, and audio/photo upload.
- Microphone recordings stop after 2 minutes. Up to 3 audio files and 5 JPG/PNG reference photos, maximum 3 MB per file.
- Uploads have previews, playback, removal and retry. Unfinished recordings, dictation and uploads block order submission. Closing the form stops microphone tracks. Microphone recordings now show an input selector and live sound meter, reject silent/too-short recordings, and wait for final recording data before stopping the microphone. Play the preview, then choose **Attach recording** before placing the order.
- Remarks and explicitly selected customer attachments are separate from internal design notes, lead files and kitchen voice instructions. Those private fields are not included in customer messages or the public order page.
- Files are stored in MongoDB, not the Render instance filesystem. Customer playback uses scoped, signed 7-day media URLs, renewed when the customer opens the order page. Removing an attachment from an order revokes that public link. Authenticated CRM staff can still access stored files.
- Successful creation queues the WhatsApp order confirmation. Edits do not resend automatically; use **Send again** in the order's WhatsApp status when an updated copy is needed.

## WhatsApp behavior

Inside the customer's 24-hour chat window, the gateway sends the confirmation, remark text, each reference image, and each recording. Audio is converted to mono MP3 (44.1 kHz, 96 kbps, `audio/mpeg`) with FFmpeg. Each message has its own idempotency key; retrying a CRM event does not duplicate accepted media messages.

Outside that window, WhatsApp only allows approved templates. The existing approved order template links to the customer order page, where the remark, pictures and recordings can be opened. Sending a template does not itself reopen the window. The customer must reply before direct media can be sent; the CRM user can then choose **Send again**. Provider errors are reported separately from the confirmation, with the order page as fallback. Provider acceptance is not a guarantee of delivery.

Keep **Settings → WhatsApp bot → Website** pointed at the deployed customer Website (not the CRM). Order messages must be enabled, the WhatsApp gateway connected, and the existing order template approved for customers without an active chat. No new environment variables or database migration are required.

## Deploy all three repositories

1. `waba`: deploy the server changes and `server/package.json` / lockfile. Run the normal dependency installation (`npm ci`); it installs the platform-specific `ffmpeg-static` executable. Do not copy Windows `node_modules` to Linux. An installation using `--ignore-scripts` will not install the binary. If your npm version enforces script approval, explicitly approve only `ffmpeg-static@5.3.0`. Keep the existing WhatsApp credentials/settings.
2. `Sales-CRM`: deploy the backend to Render and the `client` frontend to Vercel. Existing orders remain compatible. The backend must be updated before staff start using the new form.
3. `Website`: deploy the customer frontend to Vercel so the order-link fallback displays the attachments. Keep the current `/api` proxy to the CRM backend (or existing `VITE_API_BASE`).

Use a coordinated rollout: update the gateway and Website before enabling the new CRM UI. Local implementation does not update production until these repositories are pushed/deployed. Never commit `.env` or customer recordings.

## Verification

1. Open the CRM over HTTPS and use a test customer number you control. Allow microphone access yourself.
2. Add a remark, choose the correct microphone, and speak while checking the sound meter. Stop, play the preview, choose **Attach recording**, and upload a reference photo. A silent recording must be rejected. Test removal and upload-error retry. Confirm the order cannot be submitted while recording/uploading or while a preview is not yet attached.
3. Place one order. Check the saved order's remark and attachment playback.
4. With a customer WhatsApp message in the previous 24 hours, verify confirmation, remark, photo and audio on that phone. Check playback on Android/iPhone.
5. With no active chat, verify the approved template and its order link. The page must display and play attachments without a staff login.
6. Check a reference upload and voice remark on a narrow phone screen. Browser dictation is optional and browser-dependent; typing and audio upload remain available when it is unsupported.

Automated local checks: CRM server `npm test`; CRM client `npm test` and `npm run build`; Website `npm run build`; waba server `node --test src/services/cakeOrderMessage.test.js src/services/cakeOrderAttachments.test.js`. The cross-app test is `node --test e2e/cakeOrderAttachments.e2e.js`, with a disposable local MongoDB replica set on port 27999 (see `waba/server/e2e/harness.js`). It uses mocked WhatsApp, never live recipients.

Validation at implementation: CRM 44 tests passed; CRM client 9 passed; focused WhatsApp 9 passed; cross-app integration 1 passed; both frontend builds passed. The wider waba suite also ran but has failures in campaign/wallet tests (including `workspaces.findOne()` buffering timeouts); it is not a clean full-suite pass. Its dependency audit reports vulnerabilities outside the new FFmpeg dependency. Live browser preview was unavailable, so real-device microphone/visual QA and a controlled live WhatsApp test are still required after deployment.

## Recording and delivery follow-up (18 December)

Read-only inspection found that the two reported WebM recordings decoded successfully but contained silence (maximum level about -91 dB). A player or WhatsApp conversion cannot restore speech that was never captured; those recordings must be replaced by recording again with the correct microphone. The new meter/preview/silence checks prevent this from being silently accepted.

The reported CM-1013 photo and audio both had WhatsApp **delivered** callbacks. CM-1014's last inbound customer message was 16 December, so its 18 December confirmation correctly used the template/order-link fallback. Opening the order page or reading a confirmation does not open the customer reply window. Ask the customer to message the same business number, then choose **Send again** if direct media is wanted.

The CRM now refreshes the individual image/audio delivery status even when the main confirmation was already read. A closed-window notice includes the last inbound message time. These follow-up fixes require the Sales-CRM client/backend and waba backend to be deployed; no additional Website changes are needed.

### WhatsApp media scrutiny rejection

CM-1016 contained a valid, audible WebM recording, but the converted Ogg upload later received WhatsApp error `131053` (`Media file scrutiny ... failed`); the accompanying photo was delivered. The Cake-Magic gateway now converts recordings to standard mono MP3 instead. Deploy the latest **waba backend** to apply this change; the saved CRM recording can be reused with **Send again** while the customer's chat window is open. Original CRM/Website media is retained. Local conversion checks cover WAV, WebM, M4A, Ogg and MP3 inputs, including decoding and checking retained sound; actual WhatsApp delivery still needs confirmation after the new gateway is deployed.
