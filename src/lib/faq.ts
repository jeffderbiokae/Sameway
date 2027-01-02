// Questions and answers for the Help screen. Keep each answer true for the
// app as it is; change it here when a screen changes.

export type Faq = { question: string; answer: string };

export const FAQ: Faq[] = [
  {
    question: 'How does SameWay work?',
    answer:
      'Drivers who already make a trip offer their empty seats. Riders going the same way book a seat and pay the driver the price shown in the app.',
  },
  {
    question: 'How do I pay?',
    answer:
      'Pay the driver directly, in cash or by mobile money, as you agree. SameWay does not take any money. Pay only the price the app shows.',
  },
  {
    question: 'How do I find a ride?',
    answer:
      'On Home, press Find a ride. Choose where you start, where you are going and the day. SameWay shows rides that start and end within about 3 km of those places.',
  },
  {
    question: 'What is a regular ride?',
    answer:
      'A trip a driver makes on the same weekdays at the same time, for example to school or work. Take a regular seat once and SameWay books your seat on each of your days.',
  },
  {
    question: 'Where do I wait for the driver?',
    answer:
      'After you book, the ride shows the exact pickup point from 24 hours before it leaves. From 2 hours before, you also see how far away your driver is once they press On my way.',
  },
  {
    question: 'How do I cancel?',
    answer:
      'Riders: open My trips, open the ride and press Cancel my seat. Drivers: open Drive and press Cancel this ride. Please cancel as early as you can, so others are not left waiting.',
  },
  {
    question: 'Can I book without a connection?',
    answer:
      'Yes. SameWay saves the booking on your phone and sends it when the connection is back. My trips shows what is still waiting. You never get two bookings for one press.',
  },
  {
    question: 'I am under 18. Can I use SameWay?',
    answer:
      'Yes, from 13 years old. A parent or guardian must approve you first: open Parent approval on Home and type their number. They get a code by SMS, and an SMS about each booking you make.',
  },
  {
    question: 'How do I become a driver?',
    answer:
      'You must be 18 or older. On Home, press Drive with SameWay and send your request. The SameWay team checks it and tells you. Then add your car and post rides.',
  },
  {
    question: 'Something went wrong on a trip. What do I do?',
    answer:
      'In an emergency, call 112. For anything else, open Safety on Home, or Report a problem on the ride. Only the SameWay team reads reports.',
  },
  {
    question: 'How much data does SameWay use?',
    answer:
      'Very little. Screens you opened before show without a connection. Maps open only when you press a map button. Waiting for a driver who is on the way uses about 100 KB in 30 minutes.',
  },
  {
    question: 'How do I delete my account?',
    answer:
      'On Home, press Account and privacy, then Delete my account. You can also do it on the SameWay website without the app.',
  },
];

/** Questions whose text holds every word typed, ignoring case. */
export function searchFaq(query: string, faq: Faq[] = FAQ): Faq[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return faq;
  return faq.filter((item) => {
    const text = `${item.question} ${item.answer}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
