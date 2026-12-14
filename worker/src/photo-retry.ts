// An otherwise successful response without a usable image may be transient.
// Never retry a blocked prompt or a policy stop. The queue still enforces
// its existing single retry per key and both provider budgets.
export function emptyPhotoReason(feedback?: {blockReason?: string}, finish?: string) {
  return !feedback?.blockReason && finish === "STOP" ? "gemini_empty_success" : "gemini_image_unavailable";
}
export function retryPhoto(reason: string) {
  return /^(image_request_failed|gemini_empty_success|gemini_http_(408|429|5\d\d))$/.test(reason);
}
