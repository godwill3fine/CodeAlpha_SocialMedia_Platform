import { type FormEvent, type KeyboardEvent, useState } from 'react';
import { ApiError } from '../api/client';
import { useSendMessage } from '../api/messages';

const MAX_MESSAGE = 2000;

/** The box at the bottom of a chat. Enter sends; Shift+Enter starts a new line. */
export function MessageComposer({ conversationId }: { conversationId: string }) {
  const send = useSendMessage(conversationId);
  const [text, setText] = useState('');

  const characters = Array.from(text).length;
  const tooLong = characters > MAX_MESSAGE;
  const blank = text.trim().length === 0;
  const apiError = send.error instanceof ApiError ? send.error : null;
  const error = tooLong
    ? `Message must be ${MAX_MESSAGE} characters or fewer`
    : (apiError?.fields.text ?? apiError?.message);

  function submit() {
    if (blank || tooLong || send.isPending) return;
    send.mutate(text, { onSuccess: () => setText('') });
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    submit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // isComposing: Enter confirms a word in some keyboards (for example Japanese), it is not "send".
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form className="card chat__composer" onSubmit={handleSubmit} noValidate>
      <label className="visually-hidden" htmlFor="message-text">
        Write a message
      </label>
      <textarea
        id="message-text"
        className="input"
        rows={2}
        placeholder="Write a message…"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={handleKeyDown}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'message-text-error' : undefined}
      />
      {error && (
        <p className="field__error" id="message-text-error" role="alert">
          {error}
        </p>
      )}
      <div className="composer__bar">
        <span className={`composer__count${tooLong ? ' composer__count--over' : ''}`}>
          {characters} / {MAX_MESSAGE}
        </span>
        <button
          type="submit"
          className="btn btn--primary composer__post"
          disabled={send.isPending || blank || tooLong}
        >
          {send.isPending ? 'Sending…' : 'Send'}
        </button>
      </div>
    </form>
  );
}
