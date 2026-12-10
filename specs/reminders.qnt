module ReminderFlow {
  pure val WORKERS: Set[str] = Set("w1", "w2")
  pure val MAX_ATTEMPTS: int = 2
  pure val LEASE_TTL: int = 1
  pure val MAX_TIME: int = 4

  type ReminderStatus = Absent | Scheduled | Leased | Sent | Confirmed | Cancelled | Failed

  var consent: bool
  var reminderStatus: ReminderStatus
  var attempts: int
  var token: int
  var lease: int
  var workerToken: str -> int
  var sentCount: int
  var confirmedCount: int
  var sentConsented: bool
  var clock: int
  var tokenCounter: int

  action stutter = all {
    consent' = consent,
    reminderStatus' = reminderStatus,
    attempts' = attempts,
    token' = token,
    lease' = lease,
    workerToken' = workerToken,
    sentCount' = sentCount,
    confirmedCount' = confirmedCount,
    sentConsented' = sentConsented,
    clock' = clock,
    tokenCounter' = tokenCounter,
  }

  action init = all {
    consent' = true,
    reminderStatus' = Absent,
    attempts' = 0,
    token' = 0,
    lease' = 0,
    workerToken' = WORKERS.mapBy(_ => 0),
    sentCount' = 0,
    confirmedCount' = 0,
    sentConsented' = false,
    clock' = 0,
    tokenCounter' = 0,
  }

  def canSchedule: bool = consent and reminderStatus == Absent

  def canClaim: bool =
    consent and
    (reminderStatus == Scheduled or
      (reminderStatus == Leased and clock >= lease)) and
    attempts < MAX_ATTEMPTS

  def canSend(w: str): bool =
    consent and
    reminderStatus == Leased and
    workerToken.get(w) == token and
    token > 0 and
    clock < lease and
    sentCount == 0

  def canConfirm: bool =
    consent and reminderStatus == Sent and confirmedCount == 0

  action schedule = all {
    canSchedule,
    reminderStatus' = Scheduled,
    consent' = consent,
    attempts' = attempts,
    token' = token,
    lease' = lease,
    workerToken' = workerToken,
    sentCount' = sentCount,
    confirmedCount' = confirmedCount,
    sentConsented' = sentConsented,
    clock' = clock,
    tokenCounter' = tokenCounter,
  }

  action grantConsent = all {
    not(consent),
    consent' = true,
    reminderStatus' = reminderStatus,
    attempts' = attempts,
    token' = token,
    lease' = lease,
    workerToken' = workerToken,
    sentCount' = sentCount,
    confirmedCount' = confirmedCount,
    sentConsented' = sentConsented,
    clock' = clock,
    tokenCounter' = tokenCounter,
  }

  action revokeConsent = all {
    consent,
    consent' = false,
    reminderStatus' = if (reminderStatus == Scheduled or reminderStatus == Leased)
      Cancelled else reminderStatus,
    attempts' = attempts,
    token' = token,
    lease' = lease,
    workerToken' = workerToken,
    sentCount' = sentCount,
    confirmedCount' = confirmedCount,
    sentConsented' = sentConsented,
    clock' = clock,
    tokenCounter' = tokenCounter,
  }

  action tick = all {
    clock < MAX_TIME,
    clock' = clock + 1,
    consent' = consent,
    reminderStatus' = reminderStatus,
    attempts' = attempts,
    token' = token,
    lease' = lease,
    workerToken' = workerToken,
    sentCount' = sentCount,
    confirmedCount' = confirmedCount,
    sentConsented' = sentConsented,
    tokenCounter' = tokenCounter,
  }

  action claim(w: str): bool = all {
    canClaim,
    val nextToken = tokenCounter + 1
    all {
      reminderStatus' = Leased,
      attempts' = attempts + 1,
      token' = nextToken,
      lease' = clock + LEASE_TTL,
      workerToken' = workerToken.put(w, nextToken),
      tokenCounter' = nextToken,
      consent' = consent,
      sentCount' = sentCount,
      confirmedCount' = confirmedCount,
      sentConsented' = sentConsented,
      clock' = clock,
    }
  }

  action send(w: str): bool = all {
    canSend(w),
    reminderStatus' = Sent,
    sentCount' = 1,
    sentConsented' = true,
    consent' = consent,
    attempts' = attempts,
    token' = token,
    lease' = lease,
    workerToken' = workerToken,
    confirmedCount' = confirmedCount,
    clock' = clock,
    tokenCounter' = tokenCounter,
  }

  action confirm = all {
    canConfirm,
    reminderStatus' = Confirmed,
    confirmedCount' = confirmedCount + 1,
    consent' = consent,
    attempts' = attempts,
    token' = token,
    lease' = lease,
    workerToken' = workerToken,
    sentCount' = sentCount,
    sentConsented' = sentConsented,
    clock' = clock,
    tokenCounter' = tokenCounter,
  }

  action failSend(w: str): bool = all {
    consent and
    reminderStatus == Leased and
    workerToken.get(w) == token and
    token > 0 and
    clock < lease,
    if (attempts >= MAX_ATTEMPTS) {
      all {
        reminderStatus' = Failed,
        consent' = consent,
        attempts' = attempts,
        token' = token,
        lease' = lease,
        workerToken' = workerToken,
        sentCount' = sentCount,
        confirmedCount' = confirmedCount,
        sentConsented' = sentConsented,
        clock' = clock,
        tokenCounter' = tokenCounter,
      }
    } else {
      all {
        reminderStatus' = Scheduled,
        consent' = consent,
        attempts' = attempts,
        token' = token,
        lease' = lease,
        workerToken' = workerToken,
        sentCount' = sentCount,
        confirmedCount' = confirmedCount,
        sentConsented' = sentConsented,
        clock' = clock,
        tokenCounter' = tokenCounter,
      }
    }
  }

  action step = {
    nondet w = WORKERS.oneOf()
    any {
      tick,
      schedule,
      grantConsent,
      revokeConsent,
      claim(w),
      send(w),
      confirm,
      failSend(w),
    }
  }

  invariant sentAtMostOnce = sentCount <= 1
  invariant sendRequiredConsent = sentCount == 1 implies sentConsented
  invariant confirmedNeedsSend = reminderStatus == Confirmed implies sentCount == 1 and confirmedCount == 1
  invariant confirmedAtMostOnce = confirmedCount <= 1
  invariant revokedHasNoPendingWork =
    not(consent) implies reminderStatus != Leased and reminderStatus != Scheduled
  invariant attemptsBounded = attempts <= MAX_ATTEMPTS
  invariant sentStatus = sentCount == 1 implies reminderStatus == Sent or reminderStatus == Confirmed

  observation reminderScheduled = reminderStatus != Absent
  observation reminderSent = sentCount == 1
  observation reminderConfirmed = reminderStatus == Confirmed
  observation revokedCancelled = reminderStatus == Cancelled
  observation retryObserved = attempts >= 2

  run happyPathTest = {
    init
      .then(schedule)
      .then(claim("w1"))
      .then(send("w1"))
      .then(confirm)
      .then(all {
        assert(reminderStatus == Confirmed),
        assert(sentCount == 1),
        assert(confirmedCount == 1),
        stutter,
      })
  }

  run revokeConsentTest = {
    init
      .then(schedule)
      .then(revokeConsent)
      .then(all {
        assert(reminderStatus == Cancelled),
        assert(not(canClaim)),
        assert(not(canSend("w1"))),
        stutter,
      })
  }

  run staleWorkerTest = {
    init
      .then(schedule)
      .then(claim("w1"))
      .then(tick)
      .then(claim("w2"))
      .then(all {
        assert(not(canSend("w1"))),
        assert(canSend("w2")),
        stutter,
      })
      .then(send("w2"))
      .then(all {
        assert(sentCount == 1),
        stutter,
      })
  }

  run retryTest = {
    init
      .then(schedule)
      .then(claim("w1"))
      .then(failSend("w1"))
      .then(claim("w2"))
      .then(send("w2"))
      .then(all {
        assert(attempts == 2),
        assert(sentCount == 1),
        stutter,
      })
  }
}