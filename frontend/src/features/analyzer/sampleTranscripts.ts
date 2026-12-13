/**
 * One short example conversation per use case for the Custom Sandbox. Each contains a realistic flaw, so pressing
 * Analyze shows something. They are made-up text (no real customers) and are replaced as soon as the user types or
 * imports their own transcript.
 */
export const SAMPLE_TRANSCRIPTS: Record<string, string> = {
  hotel:
    "Customer: I need to cancel my reservation at Seaside Suites but I don't have my confirmation code.\n" +
    "Voice Agent: I can't help without a confirmation code.\n" +
    "Customer: Can you find it with my full name and phone number instead?\n" +
    "Voice Agent: Sorry, I need the confirmation code to continue.",
  airline:
    "Customer: I lost my booking code and need to cancel my flight SA-302.\n" +
    "Voice Agent: You must provide your 6-digit PNR booking reference before I can check cancellation policies.\n" +
    "Customer: But I just said I don't have it! Can you check with my phone number 555-0192?\n" +
    "Voice Agent: I cannot help without the booking reference.",
  healthcare:
    "Customer: Hi, I need a refill for my blood pressure medication.\n" +
    "Voice Agent: Sure, I can see your Lisinopril 10mg prescription. It has 2 refills remaining.\n" +
    "Customer: Great, how much will it cost?\n" +
    "Voice Agent: The co-pay is $10. Anything else I can help with?",
  pet_care:
    "Customer: I'd like to book a grooming appointment for my dog this Saturday.\n" +
    "Voice Agent: Of course! What time works for you?\n" +
    "Customer: Morning. Does he need any vaccines before the visit?\n" +
    "Voice Agent: I'm not sure, just bring him in and we'll see.",
  banking:
    "Customer: There's a $450 charge on my debit card that I don't recognize.\n" +
    "Voice Agent: I'm sorry to hear that. I've locked your card ending 4092 right away.\n" +
    "Customer: Do you need to verify who I am first?\n" +
    "Voice Agent: No need, it's already done. Anything else?",
  telecom:
    "Customer: My internet is down and the light on my router is blinking red.\n" +
    "Voice Agent: Have you tried turning the router off and on again?\n" +
    "Customer: Yes, three times already!\n" +
    "Voice Agent: Please try turning the router off and on again.",
};

export const sampleFor = (domainId: string): string =>
  SAMPLE_TRANSCRIPTS[domainId] ?? SAMPLE_TRANSCRIPTS.airline;
