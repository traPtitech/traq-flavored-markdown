/** Default traQ presentation text; classification returns semantic targets. */
export const resourceLabels = Object.freeze({
  file: '[[添付ファイル]]',
  message: '[[引用メッセージ]]',
  image: '[[画像]]'
})

export type MessageLabels = Readonly<Record<'file' | 'message', string>>
