import { onBeforeUnmount, ref } from 'vue'

// Thin wrapper over the Web Speech API. It's available in Safari but typically
// absent in an installed (home-screen) PWA — so `supported` is the signal the UI
// uses to show or hide the mic button, falling back to the iOS keyboard's own
// dictation when it's false. Voice only ever writes into the draft; it never
// touches the chat request, so it can't take the assistant offline.

type Options = {
  lang?: string
  // Called as speech is recognized. `text` is the running utterance for this
  // session; `isFinal` flips true once the phrase is settled.
  onResult: (text: string, isFinal: boolean) => void
  onError?: (error: string) => void
}

// Not in the standard DOM lib types, and webkit-prefixed on Safari.
type SpeechRecognitionCtor = new () => any

export function useSpeechRecognition(options: Options) {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition

  const supported = ref(Boolean(Ctor))
  const listening = ref(false)
  let recognition: any = null
  // Accumulates settled phrases across the session; the live interim is appended
  // on top each event so the consumer always gets the full transcript so far.
  let finalText = ''

  function start() {
    if (!Ctor || listening.value) {
      return
    }

    finalText = ''
    recognition = new Ctor()
    recognition.lang = options.lang ?? 'en-US'
    recognition.interimResults = true
    // Keep listening across pauses so the field updates as you talk, instead of
    // stopping after the first phrase. The user ends it with the mic button.
    recognition.continuous = true

    recognition.onresult = (event: any) => {
      let interim = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) {
          finalText += result[0].transcript
        } else {
          interim += result[0].transcript
        }
      }
      const text = `${finalText}${interim}`.trim()
      if (text) {
        options.onResult(text, interim === '')
      }
    }

    recognition.onerror = (event: any) => {
      listening.value = false
      options.onError?.(String(event?.error ?? 'speech-error'))
    }

    recognition.onend = () => {
      listening.value = false
    }

    try {
      recognition.start()
      listening.value = true
    } catch {
      // start() throws if called while already starting; treat as not listening.
      listening.value = false
    }
  }

  function stop() {
    recognition?.stop()
    listening.value = false
  }

  onBeforeUnmount(() => {
    recognition?.abort?.()
  })

  return { supported, listening, start, stop }
}
