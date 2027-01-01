/** The one lesson written by hand. Lessons that Meno makes itself come later. */
import type { Store } from '../store.ts'
import type { TreeNode } from '../../shared/api.ts'
import type { Files } from './files.ts'
import { Exercise, Lesson, type Idea } from './types.ts'

type Sample = { topic: string; title: string; asks: RegExp; ideas: Pick<Idea, 'id' | 'label' | 'statement'>[]; opening: string; exercises: Exercise[]; cases: Record<string, string[]>; markdown: string }

const FIT = 'k_fit_on_train', ORDER = 'k_scaling_keeps_order'
const ex = (id: string, kind: 'question' | 'case', idea: string, x: { prompt: string; essential: string[]; extra: string[]; wrong: string[]; askBack: string; hints: [string, string]; answer: string }): Exercise => {
  const points = (p: string, a: string[]) => a.map((text, i) => ({ id: `${p}${i + 1}`, idea, text }))
  return Exercise.parse({ id, kind, checked: true, prompt: x.prompt, rubric: { essential: points('e', x.essential), extra: points('x', x.extra), wrong: points('w', x.wrong) }, askBack: x.askBack, hints: x.hints, answer: x.answer })
}

const SCALING: Sample = {
  topic: 'scaling',
  title: 'Scaling',
  asks: /^(feature )?scal(ing|ers?)( features| data)?$/,
  ideas: [
    { id: FIT, label: 'Fitting on train and test', statement: 'Anything learned from the data before modelling, such as a scale or an average, is learned from the training data only and then reused on the test data' },
    { id: ORDER, label: 'Scaling and trees', statement: 'Scaling a feature keeps the order of its values, so models built from cuts, such as trees and forests, do not need it' },
  ],
  opening: 'Both yes and no sound right here, so let’s work it out.',
  exercises: [
    ex('x_scale_test', 'question', FIT, {
      prompt: 'You standardised your training data and trained a model on it. Now you want to score the model on the test set. What do you do with the test data first, and with which scaler?',
      essential: ['the test data must be scaled too', 'use the same scaler that was fitted on the training data'],
      extra: ['do not fit a new scaler on the test data'],
      wrong: ['leave the test data unscaled', 'fit a fresh scaler on the test set', 'fit the scaler on train and test together'],
      askBack: 'Start with the test set itself. What is its job?',
      hints: ['Look at it from the model’s side. What did a salary look like by the time the model learned from it?', 'A scaler holds two numbers, a mean and a spread. On the day the model is in use, what do you have in hand to work those out from?'],
      answer: 'Scale the test data with the scaler you fitted on train. The model only understands numbers in the scale it learned on. A scaler fitted on test would let the test set shape your inputs, and the score would look better than it really is.',
    }),
    ex('x_scale_tree', 'question', ORDER, {
      prompt: 'A decision tree splits by asking things like “is salary above 40k?”. What does standardising salary change about the splits the tree can make?',
      essential: ['nothing that matters: the same rows can still end up on each side of a split, because scaling keeps the order'],
      extra: ['the threshold becomes a different number', 'a random forest does not need scaling either'],
      wrong: ['scaling makes the tree more accurate', 'trees need scaling so that large features do not dominate', 'the splits become different groups of rows'],
      askBack: 'Forget scaling for a moment. When a tree asks “is salary above 40k?”, what does it do with the rows?',
      hints: ['Follow one person on 50k to the question “is salary above 40k?”. What does the tree need to know about them to answer it?', 'A split only asks which side of a cut a row falls on. What would have to happen to the salaries for a row to change sides?'],
      answer: 'Nothing that matters. Scaling moves the numbers but keeps their order, and a cut only cares about order, so the same groups of rows are possible. It does matter for models that work with distances or gradients, such as k-nearest neighbours or a neural network.',
    }),
    ex('x_fill_ages', 'case', FIT, {
      prompt: 'Some ages are missing in your data, so you fill the gaps with the average age. Which rows do you take that average from?',
      essential: ['from the training rows only'],
      extra: ['reuse that same average to fill the gaps in the test rows'],
      wrong: ['from all rows, train and test together', 'from the test rows for the test set', 'from each set separately'],
      askBack: 'What does the average depend on?',
      hints: ['Is the average age something you know in advance, or something you find out from the data?', 'Picture the day you score the model. What are the test rows playing the part of?'],
      answer: 'From the training rows only, and then the same number fills the gaps in test. Otherwise the test rows have shaped your inputs, which is the same leak as fitting a scaler on them.',
    }),
    ex('x_vocabulary', 'case', FIT, {
      prompt: 'You turn customer reviews into word counts, and a word has to be in your vocabulary to be counted. A review in the test set uses a word that no training review has. Does that word go into the vocabulary, and why?',
      essential: ['no, the word is left out of the vocabulary', 'the vocabulary is built from the training reviews only'],
      extra: ['the unknown word is ignored or counted as unknown'],
      wrong: ['yes, add it so no information is lost', 'build the vocabulary from all reviews', 'build a separate vocabulary for the test set'],
      askBack: 'Where does a vocabulary come from in the first place?',
      hints: ['Follow a test review through your code. Which steps does it go through before the model gives an answer?', 'What does a model need to have seen of a word before that word can tell it anything?'],
      answer: 'No. The vocabulary is learned from the data, so it is learned from the training reviews and then reused. A word seen only in test is ignored or counted as unknown, exactly as it would be with a review that arrives next month.',
    }),
    ex('x_log_price', 'case', ORDER, {
      prompt: 'A teammate wants to replace every house price with its logarithm before giving it to a random forest as an input, “because the big prices drown out the small ones”. What will that do for the forest?',
      essential: ['nothing that matters: a logarithm keeps the order of the prices, so the forest can make the same splits'],
      extra: ['it is harmless but not needed for a forest', 'it could matter for a linear model, a neural network or k-nearest neighbours'],
      wrong: ['it helps, because large values no longer dominate', 'the forest becomes more accurate', 'the forest splits the houses into different groups'],
      askBack: 'What does a tree in the forest ask about a price?',
      hints: ['Follow one house, at 900k, through a single tree. What does the tree do with its price?', 'A tree sends each house left or right of a cut. What would have to happen to the prices for a house to change sides?'],
      answer: 'Nothing that matters. The logarithm squeezes the prices together but keeps them in the same order, and a forest only ever asks whether a value is above or below a cut. It is harmless here and not needed.',
    }),
    ex('x_which_model', 'case', ORDER, {
      prompt: 'You change a distance column from metres to kilometres and train two models again: k-nearest neighbours and gradient-boosted trees. Which one can give different predictions now, and why does the other not?',
      essential: ['k-nearest neighbours can change', 'the trees do not, because the order of the values is the same so the same splits are possible'],
      extra: ['k-nearest neighbours adds up raw differences, so the size of the numbers matters'],
      wrong: ['both change', 'the boosted trees change', 'neither changes'],
      askBack: 'What does each of the two models do with the number in that column?',
      hints: ['Look at how each model uses the column. What does k-nearest neighbours work out from it?', 'Now the trees. What does one split need to know about a distance?'],
      answer: 'k-nearest neighbours can change, because it adds up raw differences, and a column in kilometres now counts for far less. The trees only ask whether a value is above or below a cut, and the order of the values has not changed.',
    }),
  ],
  cases: { [FIT]: ['x_fill_ages', 'x_vocabulary'], [ORDER]: ['x_log_price', 'x_which_model'] },
  markdown: `## The idea

Salaries run to the hundred thousands and ages to about a hundred. A model that adds the two up, or measures how far apart two people are, hears only the salary. Scaling puts every column on a similar range, so each one gets a say.

The usual way is to take away the column’s average and divide by its spread. Most values then land between −2 and 2.

## Where people trip

The average and the spread are learned from data. Which data they may come from decides whether you can trust your test score.

Not every model cares about the size of a number. Before adding a scaler, ask what the model does with the numbers it is given.

## In real work

In a pull request, find the line where the scaler is fitted, and check what comes before it and after it.

Sooner or later somebody asks: “Should you scale the test data?”`,
}

/** What Meno wrote in a lesson that came with the app. A lesson that was made keeps it with itself. */
export const sampleText = (topic: string): string | null => [SCALING].find((s) => s.topic === topic)?.markdown ?? null
export const sampleFor = (topic: string): Sample | null => [SCALING].find((s) => s.asks.test(topic)) ?? null

/** The lesson is there to be opened from the first start. Its ideas stay when its page is thrown away, so it does not come back on its own. */
export async function firstLesson(store: Store, files: Files, now: () => number = Date.now): Promise<void> {
  if (!files.ideas.some((i) => i.createdBy === 'sample')) await publishSample(store, files, SCALING, now)
}
/** Put the lesson on a page of its own. Asked for again, it is the same page. */
export async function publishSample(store: Store, files: Files, s: Sample, now: () => number): Promise<string> {
  const all = (n: TreeNode[]): string[] => n.flatMap((x) => [x.id, ...all(x.children)])
  const had = all(store.tree()).find((id) => { const l = files.lesson(id); return l.topic === s.topic && l.status === 'ready' })
  if (had) return had
  const page = await store.createPage(s.title, null, { lesson: true })
  await files.addIdeas(...s.ideas.map((i) => ({ ...i, home: page, prereqs: [], createdBy: 'sample', createdAt: new Date(now()).toISOString() })))
  await files.putLesson(page, () => Lesson.parse({
    v: 1, topic: s.topic, version: 1, status: 'ready', ideas: s.ideas.map((i) => i.id), opening: s.opening,
    chain: s.exercises.filter((x) => x.kind === 'question').map((x) => x.id), exercises: Object.fromEntries(s.exercises.map((x) => [x.id, x])), cases: s.cases,
  }))
  await store.submit(page, { kind: 'publish_lesson', version: 1, markdown: s.markdown, previous: null })
  return page
}
