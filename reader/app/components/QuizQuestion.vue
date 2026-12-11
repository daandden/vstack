<script lang="ts">
import { type } from "@oh-my-pi/omptype";

const answered = type("string").narrow(answer => answer.trim().length > 0);
const choiceSchema = type({ answer: answered.configure({ message: "choose an answer" }) });
const textSchema = type({ answer: answered.configure({ message: "enter an answer" }) });
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const numberSchema = type({
  answer: type("string")
    .narrow(answer => decimal.test(answer.trim()) && Number.isFinite(Number(answer)))
    .configure({ message: ({ data }) => typeof data === "string" && data.trim() ? "enter a number, such as 5 or 2.5" : "enter an answer" })
    .pipe(Number),
});
</script>

<script setup lang="ts">
import { revalidateLogic, useForm, type StandardSchemaV1 } from "@tanstack/vue-form";
import type { Quiz } from "#flow/model.ts";
import { grade, type Attempt } from "~/composables/learning";
import { Button } from "@ui-sdk/vue/button";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/vue/radio";
import { Field, FieldError, FieldLabel } from "@ui-sdk/vue/field";
import { Input } from "@ui-sdk/vue/input";

const { q, attempts } = defineProps<{ q: Quiz["questions"][number]; attempts: readonly Attempt[] }>();
const emit = defineEmits<{ answer: [answer: string] }>();
const id = useId();
const checkLabel = computed(() => `Check answer: ${q.prompt}`);
const confirmSave = computed(() => `Save your quiz progress for “${q.prompt}” with this Flow?`);
const errorId = `${id}-error`;
function messages(errors: readonly (string | { message: string } | undefined)[]) {
  return [...new Set(errors.flatMap(error => {
    const message = typeof error === "string" ? error : error?.message;
    return message ? [message] : [];
  }))];
}
const isNumber = computed(() => "number" in q.answer);
const schema = computed(() => q.choices ? choiceSchema : isNumber.value ? numberSchema : textSchema);
const validator = computed<StandardSchemaV1<{ answer: string }, { answer: string | number }>>(() => schema.value);
const form = useForm({
  defaultValues: { answer: "" },
  validationLogic: revalidateLogic(),
  validators: { onDynamic: validator.value },
  onSubmit: ({ value }) => {
    const parsed = schema.value(value);
    if (!(parsed instanceof type.errors)) emit("answer", String(parsed.answer));
  },
});
watch(validator, onDynamic => form.update({ ...form.options, validators: { onDynamic } }));
const correct = computed(() => {
  const last = attempts.at(-1);
  return last ? grade(q, last.answer) : undefined;
});
</script>

<template>
  <form :data-question="q.ref" class="quiz-form flex flex-wrap items-center gap-x-2 gap-y-1" novalidate @submit.prevent="form.handleSubmit()">
    <component :is="form.Field" v-slot="{ field }" name="answer">
      <fieldset class="m-0 min-w-0 basis-full border-0 p-0">
        <legend class="mbe-1" v-html="inline(q.prompt)" />
        <Field :invalid="field.state.meta.errors.length ? true : undefined" :class="q.choices ? 'grid min-w-0 gap-1' : 'flex min-w-0 flex-wrap items-center gap-2'">
          <div v-if="q.choices" class="grid gap-1">
            <RadioGroup :name="id" :aria-label="q.prompt" :value="field.state.value" class="grid gap-1" @value-change="field.handleChange($event ?? '')">
              <label v-for="c in q.choices" :key="c.ref" class="flex min-h-6 flex-wrap items-center gap-2">
                <Radio :value="c.ref" :aria-label="c.label" :aria-invalid="field.state.meta.errors.length ? true : undefined" :aria-describedby="field.state.meta.errors.length ? errorId : undefined"
                  class="quiz-radio grid size-3 place-items-center rounded-full border border-flow-border" @blur="field.handleBlur()" @keydown.enter.prevent="form.handleSubmit()">
                  <RadioIndicator class="size-1 rounded-full bg-flow-muted" />
                </Radio> {{ c.label }}
              </label>
            </RadioGroup>
          </div>
          <div v-else class="flex flex-wrap items-center gap-2">
            <FieldLabel class="sr-only">Answer</FieldLabel>
            <Input :value="field.state.value" :aria-label="`Answer: ${q.prompt}`" :inputmode="isNumber ? 'decimal' : undefined" type="text" class="max-w-30" @value-change="field.handleChange" @blur="field.handleBlur()" />
            <Button type="submit" :data-agent-confirm="confirmSave" :aria-label="checkLabel" data-reader-button="normal" class="quiz-check">Check answer</Button>
          </div>
          <FieldError v-if="field.state.meta.errors.length" :id="errorId" match role="alert" class="grid gap-1 text-small text-flow-subtext" data-state="failed">
            <span v-for="message in messages(field.state.meta.errors)" :key="message" class="meta">
              <span class="state-dot" aria-hidden="true" />
              <span>{{ message }}</span>
            </span>
          </FieldError>
        </Field>
      </fieldset>
      <Button v-if="q.choices" type="submit" :data-agent-confirm="confirmSave" :aria-label="checkLabel" data-reader-button="normal" class="quiz-check">Check answer</Button>
      <p class="quiz-feedback meta empty:absolute" role="status" :data-correct="correct" :data-state="correct === undefined ? undefined : correct ? 'finished' : 'waiting'">
        <template v-if="correct !== undefined && !field.state.meta.errors.length"><span class="state-dot" aria-hidden="true" /><span><span>{{ correct ? "correct" : "not yet" }}</span> <span class="text-flow-subtext">{{ q.explanation }} Attempts: {{ attempts.length }}.</span></span></template>
      </p>
    </component>
  </form>
</template>

<style scoped>
.quiz-check[data-reader-button] { padding-inline: calc(var(--spacing-3) - 1px); }
.quiz-form :deep(.quiz-radio[data-checked]) { border-color: var(--color-text); background: var(--color-text); }
</style>
