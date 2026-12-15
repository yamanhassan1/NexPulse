# NexPulse interactive zsh configuration.
autoload -Uz add-zsh-hook

__nexpulse_precmd() {
  local exit_code=$?
  printf '\033]133;D;%s\007' "$exit_code"
  printf '\033]7;file://%s%s\007' "${HOST:-nexpulse}" "$PWD"
  printf '\033]133;A\007'
}

__nexpulse_preexec() {
  printf '\033]133;C\007'
}

add-zsh-hook precmd __nexpulse_precmd
add-zsh-hook preexec __nexpulse_preexec

cd /workspace 2>/dev/null || true
PROMPT=$'%{\e[1;32m%}%~%{\e[0m%} $ '
