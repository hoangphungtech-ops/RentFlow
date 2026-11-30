function tlv(id: string, value: string): string {
  return id + String(value.length).padStart(2, '0') + value
}

function toAscii(text: string, maxLen: number): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'D')
    .replace(/[^A-Za-z0-9 -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, maxLen)
}

function crc16Ccitt(input: string): string {
  let crc = 0xffff
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

export function buildVietQrPayload(params: {
  bankBin: string
  bankAccountNo: string
  amount: number
  note: string
}): string {
  const bin = params.bankBin.replace(/\D/g, '')
  const accountNo = params.bankAccountNo.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  const roundedAmount = Math.max(0, Math.round(params.amount))
  const cleanNote = toAscii(params.note, 50)

  const beneficiary = tlv('00', bin) + tlv('01', accountNo)
  const napasAccount = tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA')

  let payload =
    tlv('00', '01') +
    tlv('01', roundedAmount > 0 ? '12' : '11') +
    tlv('38', napasAccount) +
    tlv('53', '704')

  if (roundedAmount > 0) payload += tlv('54', String(roundedAmount))
  payload += tlv('58', 'VN')
  if (cleanNote) payload += tlv('62', tlv('08', cleanNote))

  payload += '6304'
  return payload + crc16Ccitt(payload)
}

