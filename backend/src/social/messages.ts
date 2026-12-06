export function outcomeMessage(input: { code: number; message: string }): { message: string; reconnect: boolean } {
  const text = input.message.replace(/access_token=[^\s&]+/gi, "").replace(/\s+/g, " ").trim();
  if (input.code === 190 || input.code === 102 || input.code === 463 || input.code === 467) {
    return { message: "The Facebook connection expired. Connect the Page again.", reconnect: true };
  }
  if (/publishing authorization/i.test(text)) {
    return { message: "This Page needs Page Publishing Authorization in Meta Business Settings before it can publish.", reconnect: false };
  }
  if (text.length > 0 && text.length <= 240 && !/token|secret|password/i.test(text)) {
    return { message: text, reconnect: false };
  }
  return { message: "Meta rejected the post.", reconnect: false };
}
