// Makes the private price-approval link for one Stuff2Sold consignor.
// Usage: S2S_LINK_SECRET=... node scripts/s2s-link.mjs recXXXXXXXXXXXXXX
// The secret must match the S2S_LINK_SECRET set on the stuff2sold-prices function.
import { createHmac } from 'node:crypto'

const id = process.argv[2]
const secret = process.env.S2S_LINK_SECRET
if (!/^rec[A-Za-z0-9]{14}$/.test(id ?? '') || !secret) {
  console.error('Usage: S2S_LINK_SECRET=... node scripts/s2s-link.mjs <Consignors record id>')
  process.exit(1)
}
const sig = createHmac('sha256', secret).update(id).digest('hex').slice(0, 32)
console.log(`https://thomasshepard.github.io/shep-portal/#/s2s-prices/${id}.${sig}`)
