# terminALL zsh integration: records the command lines you run in this shell, with the folder they
# started in, when they started and finished, and their exit status, so terminALL's timeline can show
# them (when its [shell_history] setting is on). Nothing else is recorded: not their output, not your
# environment and not your history file. Recorded command lines can contain secrets you typed.
#
# Install (see README.md, "Shell history"):
#   terminall --print-zsh-integration > ~/.config/terminall/terminall.zsh
# and add this line to ${ZDOTDIR:-$HOME}/.zshrc:
#   [[ -r ~/.config/terminall/terminall.zsh ]] && source ~/.config/terminall/terminall.zsh
#
# In a shell that sourced it:
#   terminall-history-pause     stop recording in this shell (terminall-history-resume starts again)
#   terminall-history-disable   remove terminALL's hooks from this shell (other hooks stay)
#   terminall-history-status    say whether this shell records, and where
#
# Records go to ${TERMINALL_HISTORY_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/terminall/shell}, a
# folder only you can read: one file per shell (<shell id>.<segment>.log), a new segment after
# 512 KB, the last 3 segments of a shell kept, and files untouched for 7 days removed when a shell
# starts. Delete the folder to delete everything recorded.
#
# Format, version 1: one line per event, fields separated by a tab, the first field "T1".
#   T1 <tab> H <tab> shell id <tab> pid <tab> tty <tab> shell start <tab> segment     (each file's first line)
#   T1 <tab> S <tab> seq <tab> start time <tab> flags <tab> folder <tab> command      (preexec)
#   T1 <tab> F <tab> seq <tab> end time <tab> exit status                              (the next precmd)
# Times are seconds since the epoch with a fraction. In the folder and the command a backslash is
# written as \\, a tab as \t, a newline as \n and a carriage return as \r; everything else (quotes,
# Unicode) is written as it is, in UTF-8. flags: "-" the command as typed; "t" the same, cut to its
# first 16384 characters; "u" zsh didn't pass the typed text (the history mechanism was off), so the
# command field is empty.

# Interactive shells with a terminal of this Mac only; anything else (scripts, zsh -c, pipes) records nothing.
[[ -o interactive && -t 0 && -t 1 && $TTY == /dev/tty* ]] || return 0

function {
  emulate -L zsh
  zmodload zsh/datetime 2>/dev/null || return 0
  zmodload -F zsh/files b:zf_mkdir b:zf_chmod b:zf_rm 2>/dev/null || return 0
  autoload -Uz add-zsh-hook 2>/dev/null || return 0

  # Sourcing again (a reloaded .zshrc) keeps this shell's id, numbering and pending command.
  if (( ! ${+_terminall_id} )); then
    typeset -g _terminall_id="${EPOCHSECONDS}-$$-${RANDOM}"
    typeset -g _terminall_start=$EPOCHREALTIME
    typeset -gi _terminall_seq=0 _terminall_pending=0 _terminall_seg=1 _terminall_bytes=0 _terminall_paused=0
  fi
  typeset -gi _terminall_unhook=0
  typeset -g _terminall_dir=${TERMINALL_HISTORY_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/terminall/shell}
  typeset -gi _terminall_max_bytes=524288 _terminall_keep=3 _terminall_max_chars=16384

  # record files (named like the script names them) that nobody wrote to for 7 days
  local -a old=( $_terminall_dir/<->-<->-<->.<->.log(N.m+7) )
  if (( $#old )); then
    zf_rm -f -- $old 2>/dev/null || true
  fi

  add-zsh-hook preexec _terminall_preexec   # add-zsh-hook never adds a function twice
  add-zsh-hook precmd _terminall_precmd
}

# One event line ($1, without its newline) into this shell's current file. A write that can't happen
# (no folder, no permission, full disk) is skipped without a message. Hooks use builtins only (no
# subshell, no other program per command), and every command that can fail is part of a condition,
# so a user's ERR_EXIT or TRAPZERR never sees terminALL's failures.
_terminall_write() {
  emulate -L zsh
  if (( _terminall_bytes + ${#1} + 1 > _terminall_max_bytes )); then
    _terminall_seg=$(( _terminall_seg + 1 ))
    _terminall_bytes=0
    if (( _terminall_seg > _terminall_keep )); then
      zf_rm -f -- "$_terminall_dir/$_terminall_id.$(( _terminall_seg - _terminall_keep )).log" 2>/dev/null || true
    fi
  fi
  local file="$_terminall_dir/$_terminall_id.$_terminall_seg.log"
  if [[ ! -e $file ]]; then
    if [[ ! -d $_terminall_dir ]]; then
      zf_mkdir -p -m 700 -- $_terminall_dir 2>/dev/null || true
    fi
    local header="T1"$'\t'"H"$'\t'"$_terminall_id"$'\t'"$$"$'\t'"${TTY#/dev/}"$'\t'"$_terminall_start"$'\t'"$_terminall_seg"
    { print -r -- "$header" >> $file } 2>/dev/null || true
    zf_chmod 600 $file 2>/dev/null || true
    _terminall_bytes=$(( ${#header} + 1 ))
  fi
  { print -r -- "$1" >> $file } 2>/dev/null || true
  _terminall_bytes=$(( _terminall_bytes + ${#1} + 1 ))
  return 0
}

_terminall_escape() {
  # \ -> \\, tab -> \t, newline -> \n, carriage return -> \r; the result in $REPLY
  REPLY=${1//\\/\\\\}
  REPLY=${REPLY//$'\t'/\\t}
  REPLY=${REPLY//$'\n'/\\n}
  REPLY=${REPLY//$'\r'/\\r}
  return 0
}

_terminall_preexec() {
  emulate -L zsh
  if (( _terminall_paused )); then
    return 0
  fi
  local now=$EPOCHREALTIME cmd=$1 flags=- folder REPLY
  if [[ -z $cmd ]]; then
    flags=u
  elif (( ${#cmd} > _terminall_max_chars )); then
    cmd=${cmd[1,_terminall_max_chars]}
    flags=t
  fi
  _terminall_seq=$(( _terminall_seq + 1 ))
  _terminall_pending=$_terminall_seq
  _terminall_escape "$PWD"
  folder=$REPLY
  _terminall_escape "$cmd"
  _terminall_write "T1"$'\t'"S"$'\t'"$_terminall_seq"$'\t'"$now"$'\t'"$flags"$'\t'"$folder"$'\t'"$REPLY"
  return 0
}

_terminall_precmd() {
  local _terminall_status=$?      # first: the status zsh reports for the command line that just ended
  emulate -L zsh
  if (( _terminall_pending )); then
    local seq=$_terminall_pending
    _terminall_pending=0
    _terminall_write "T1"$'\t'"F"$'\t'"$seq"$'\t'"$EPOCHREALTIME"$'\t'"$_terminall_status"
  fi
  if (( _terminall_unhook )); then          # terminall-history-disable ran: its own line is finished now
    _terminall_unhook=0
    add-zsh-hook -d preexec _terminall_preexec
    add-zsh-hook -d precmd _terminall_precmd
  fi
  return 0
}

terminall-history-pause() {
  _terminall_paused=1
  print -r -- "terminALL: not recording this shell's commands (terminall-history-resume starts again)"
}

terminall-history-resume() {
  _terminall_paused=0
  print -r -- "terminALL: recording this shell's commands again"
}

terminall-history-disable() {
  # the hooks go at the next prompt, after the finish of this command line is recorded
  if (( ${precmd_functions[(I)_terminall_precmd]} )); then
    _terminall_unhook=1
  fi
  add-zsh-hook -d preexec _terminall_preexec
  print -r -- "terminALL: hooks removed from this shell; remove the source line from your .zshrc to stop it in new shells"
}

terminall-history-status() {
  if (( ! ${precmd_functions[(I)_terminall_precmd]} )); then
    print -r -- "terminALL: not recording (hooks removed)"
  elif (( _terminall_paused )); then
    print -r -- "terminALL: paused"
  else
    print -r -- "terminALL: recording to $_terminall_dir/$_terminall_id.$_terminall_seg.log"
  fi
}
