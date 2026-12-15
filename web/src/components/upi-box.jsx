import { money } from '../lib/format.js';

export const UpiBox = ({ upi, amount }) => (
  <div class="upi">
    <h2>Scan to pay {money(amount)}</h2>
    <img src={`data:image/svg+xml,${encodeURIComponent(upi.qr)}`} alt="UPI payment QR code" />
    <p class="sub">Google Pay, PhonePe, Paytm or any UPI app</p>
  </div>
);
