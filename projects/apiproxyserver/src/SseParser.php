<?php

class SseParser
{
    private string $buffer = '';
    private string $eventName = '';
    private array $dataLines = [];
    private ?string $eventId = null;
    public ?string $lastEventId = null;
    public ?int $retry = null;

    public function feed(string $text, callable $onEvent): void
    {
        if ($text === '') {
            return;
        }
        $this->buffer .= $text;
        $length = strlen($this->buffer);
        $start = 0;
        $index = 0;
        while ($index < $length) {
            $character = $this->buffer[$index];
            if ($character !== "\n" && $character !== "\r") {
                $index++;
                continue;
            }
            if ($character === "\r" && $index === $length - 1) {
                break;
            }
            $line = substr($this->buffer, $start, $index - $start);
            if ($character === "\r" && $index + 1 < $length && $this->buffer[$index + 1] === "\n") {
                $index++;
            }
            $start = $index + 1;
            $this->processLine($line, $onEvent);
            $index++;
        }
        $this->buffer = substr($this->buffer, $start);
    }

    private function processLine(string $line, callable $onEvent): void
    {
        if ($line === '') {
            $this->dispatch($onEvent);
            return;
        }
        if (str_starts_with($line, ':')) {
            return;
        }
        $colon = strpos($line, ':');
        $field = $colon === false ? $line : substr($line, 0, $colon);
        $value = $colon === false ? '' : substr($line, $colon + 1);
        if (str_starts_with($value, ' ')) {
            $value = substr($value, 1);
        }
        switch ($field) {
            case 'data':
                $this->dataLines[] = $value;
                break;
            case 'event':
                $this->eventName = $value;
                break;
            case 'id':
                if (!str_contains($value, "\0")) {
                    $this->eventId = $value;
                    $this->lastEventId = $value;
                }
                break;
            case 'retry':
                if (preg_match('/^\d+$/', $value) === 1) {
                    $this->retry = (int) $value;
                }
                break;
        }
    }

    private function dispatch(callable $onEvent): void
    {
        if (count($this->dataLines) > 0) {
            $event = ['data' => implode("\n", $this->dataLines)];
            if ($this->eventName !== '') {
                $event['event'] = $this->eventName;
            }
            if ($this->eventId !== null) {
                $event['id'] = $this->eventId;
            }
            $onEvent($event);
        }
        $this->eventName = '';
        $this->dataLines = [];
        $this->eventId = null;
    }
}
