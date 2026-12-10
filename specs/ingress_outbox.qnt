module IngressOutboxSpec {
  // Small-scope model: two messages in one session plus one message in another.
  // m1 is received before m2; m3 is independent.
  pure val MESSAGES: Set[str] = Set("m1", "m2")
  pure val WORKERS: Set[str] = Set("w1", "w2")
  pure val MAX_ATTEMPTS: int = 2
  pure val LEASE_TTL: int = 1
  pure val MAX_TIME: int = 3

  type MsgStatus = Absent | Received | Processing | Done | Failed
  type OutboxStatus = NoOutbox | Ready | Sending | Sent | Dead

  pure def sessionOf(m: str): str = "s1"
  pure def seqOf(m: str): int = if (m == "m1") 1 else 2

  var status: str -> MsgStatus
  var inboxAttempts: str -> int
  var inboxToken: str -> int
  var inboxLease: str -> int
  var workerToken: str -> int
  var outboxStatus: str -> OutboxStatus
  var outboxAttempts: str -> int
  var outboxToken: str -> int
  var outboxLease: str -> int
  var completions: str -> int
  var deliveries: str -> int
  var duplicateCount: int
  var clock: int
  var tokenCounter: int

  action stutter = all {
    status' = status,
    inboxAttempts' = inboxAttempts,
    inboxToken' = inboxToken,
    inboxLease' = inboxLease,
    workerToken' = workerToken,
    outboxStatus' = outboxStatus,
    outboxAttempts' = outboxAttempts,
    outboxToken' = outboxToken,
    outboxLease' = outboxLease,
    completions' = completions,
    deliveries' = deliveries,
    duplicateCount' = duplicateCount,
    clock' = clock,
    tokenCounter' = tokenCounter,
  }

  action init = all {
    status' = MESSAGES.mapBy(_ => Absent),
    inboxAttempts' = MESSAGES.mapBy(_ => 0),
    inboxToken' = MESSAGES.mapBy(_ => 0),
    inboxLease' = MESSAGES.mapBy(_ => 0),
    workerToken' = WORKERS.mapBy(_ => 0),
    outboxStatus' = MESSAGES.mapBy(_ => NoOutbox),
    outboxAttempts' = MESSAGES.mapBy(_ => 0),
    outboxToken' = MESSAGES.mapBy(_ => 0),
    outboxLease' = MESSAGES.mapBy(_ => 0),
    completions' = MESSAGES.mapBy(_ => 0),
    deliveries' = MESSAGES.mapBy(_ => 0),
    duplicateCount' = 0,
    clock' = 0,
    tokenCounter' = 0,
  }

  pure def earlierSameSession(n: str, m: str): bool =
    sessionOf(n) == sessionOf(m) and seqOf(n) < seqOf(m)

  def noEarlierAbsent(m: str): bool =
    MESSAGES.forall(n => not(earlierSameSession(n, m) and status.get(n) == Absent))

  def noEarlierUnfinished(m: str): bool =
    MESSAGES.forall(n =>
      not(
        earlierSameSession(n, m) and
        (status.get(n) == Received or status.get(n) == Processing)
      )
    )

  def noEarlierUnsentOutbox(m: str): bool =
    MESSAGES.forall(n =>
      not(
        earlierSameSession(n, m) and
        (outboxStatus.get(n) == Ready or outboxStatus.get(n) == Sending)
      )
    )

  def canClaimInbox(m: str): bool =
    (status.get(m) == Received or
      (status.get(m) == Processing and clock >= inboxLease.get(m))) and
    inboxAttempts.get(m) < MAX_ATTEMPTS and
    noEarlierUnfinished(m)

  def hasInboxLease(m: str, w: str): bool =
    status.get(m) == Processing and
    workerToken.get(w) == inboxToken.get(m) and
    inboxToken.get(m) > 0 and
    clock < inboxLease.get(m)

  def canClaimOutbox(m: str): bool =
    status.get(m) == Done and
    (outboxStatus.get(m) == Ready or
      (outboxStatus.get(m) == Sending and clock >= outboxLease.get(m))) and
    outboxAttempts.get(m) < MAX_ATTEMPTS and
    noEarlierUnsentOutbox(m)

  def hasOutboxLease(m: str, w: str): bool =
    outboxStatus.get(m) == Sending and
    workerToken.get(w) == outboxToken.get(m) and
    outboxToken.get(m) > 0 and
    clock < outboxLease.get(m)

  action ingestNew(m: str): bool = all {
    status.get(m) == Absent,
    noEarlierAbsent(m),
    status' = status.put(m, Received),
    outboxStatus' = outboxStatus.put(m, NoOutbox),
    inboxAttempts' = inboxAttempts,
    inboxToken' = inboxToken,
    inboxLease' = inboxLease,
    workerToken' = workerToken,
    outboxAttempts' = outboxAttempts,
    outboxToken' = outboxToken,
    outboxLease' = outboxLease,
    completions' = completions,
    deliveries' = deliveries,
    duplicateCount' = duplicateCount,
    clock' = clock,
    tokenCounter' = tokenCounter,
  }

  action ingestDuplicate(m: str): bool = all {
    status.get(m) != Absent,
    duplicateCount' = duplicateCount + 1,
    status' = status,
    inboxAttempts' = inboxAttempts,
    inboxToken' = inboxToken,
    inboxLease' = inboxLease,
    workerToken' = workerToken,
    outboxStatus' = outboxStatus,
    outboxAttempts' = outboxAttempts,
    outboxToken' = outboxToken,
    outboxLease' = outboxLease,
    completions' = completions,
    deliveries' = deliveries,
    clock' = clock,
    tokenCounter' = tokenCounter,
  }

  action tick = all {
    clock < MAX_TIME,
    clock' = clock + 1,
    status' = status,
    inboxAttempts' = inboxAttempts,
    inboxToken' = inboxToken,
    inboxLease' = inboxLease,
    workerToken' = workerToken,
    outboxStatus' = outboxStatus,
    outboxAttempts' = outboxAttempts,
    outboxToken' = outboxToken,
    outboxLease' = outboxLease,
    completions' = completions,
    deliveries' = deliveries,
    duplicateCount' = duplicateCount,
    tokenCounter' = tokenCounter,
  }

  action claimInbox(m: str, w: str): bool = all {
    canClaimInbox(m),
    val nextToken = tokenCounter + 1
    all {
      status' = status.put(m, Processing),
      inboxAttempts' = inboxAttempts.put(m, inboxAttempts.get(m) + 1),
      inboxToken' = inboxToken.put(m, nextToken),
      inboxLease' = inboxLease.put(m, clock + LEASE_TTL),
      workerToken' = workerToken.put(w, nextToken),
      tokenCounter' = nextToken,
      outboxStatus' = outboxStatus,
      outboxAttempts' = outboxAttempts,
      outboxToken' = outboxToken,
      outboxLease' = outboxLease,
      completions' = completions,
      deliveries' = deliveries,
      duplicateCount' = duplicateCount,
      clock' = clock,
    }
  }

  action completeInbox(m: str, w: str): bool = all {
    hasInboxLease(m, w),
    outboxStatus.get(m) == NoOutbox,
    status' = status.put(m, Done),
    outboxStatus' = outboxStatus.put(m, Ready),
    completions' = completions.put(m, completions.get(m) + 1),
    inboxAttempts' = inboxAttempts,
    inboxToken' = inboxToken,
    inboxLease' = inboxLease,
    workerToken' = workerToken,
    outboxAttempts' = outboxAttempts,
    outboxToken' = outboxToken,
    outboxLease' = outboxLease,
    deliveries' = deliveries,
    duplicateCount' = duplicateCount,
    clock' = clock,
    tokenCounter' = tokenCounter,
  }

  action failInbox(m: str, w: str): bool = all {
    hasInboxLease(m, w),
    outboxStatus.get(m) == NoOutbox,
    if (inboxAttempts.get(m) < MAX_ATTEMPTS) {
      all {
        status' = status.put(m, Received),
        inboxLease' = inboxLease.put(m, 0),
        inboxToken' = inboxToken,
        inboxAttempts' = inboxAttempts,
        workerToken' = workerToken,
        outboxStatus' = outboxStatus,
        outboxAttempts' = outboxAttempts,
        outboxToken' = outboxToken,
        outboxLease' = outboxLease,
        completions' = completions,
        deliveries' = deliveries,
        duplicateCount' = duplicateCount,
        clock' = clock,
        tokenCounter' = tokenCounter,
      }
    } else {
      all {
        status' = status.put(m, Failed),
        inboxLease' = inboxLease.put(m, 0),
        inboxToken' = inboxToken,
        inboxAttempts' = inboxAttempts,
        workerToken' = workerToken,
        outboxStatus' = outboxStatus,
        outboxAttempts' = outboxAttempts,
        outboxToken' = outboxToken,
        outboxLease' = outboxLease,
        completions' = completions,
        deliveries' = deliveries,
        duplicateCount' = duplicateCount,
        clock' = clock,
        tokenCounter' = tokenCounter,
      }
    }
  }

  action claimOutbox(m: str, w: str): bool = all {
    canClaimOutbox(m),
    val nextToken = tokenCounter + 1
    all {
      outboxStatus' = outboxStatus.put(m, Sending),
      outboxAttempts' = outboxAttempts.put(m, outboxAttempts.get(m) + 1),
      outboxToken' = outboxToken.put(m, nextToken),
      outboxLease' = outboxLease.put(m, clock + LEASE_TTL),
      workerToken' = workerToken.put(w, nextToken),
      tokenCounter' = nextToken,
      status' = status,
      inboxAttempts' = inboxAttempts,
      inboxToken' = inboxToken,
      inboxLease' = inboxLease,
      completions' = completions,
      deliveries' = deliveries,
      duplicateCount' = duplicateCount,
      clock' = clock,
    }
  }

  action deliverOutbox(m: str, w: str): bool = all {
    hasOutboxLease(m, w),
    deliveries.get(m) == 0,
    outboxStatus' = outboxStatus.put(m, Sent),
    deliveries' = deliveries.put(m, deliveries.get(m) + 1),
    status' = status,
    inboxAttempts' = inboxAttempts,
    inboxToken' = inboxToken,
    inboxLease' = inboxLease,
    workerToken' = workerToken,
    outboxAttempts' = outboxAttempts,
    outboxToken' = outboxToken,
    outboxLease' = outboxLease,
    completions' = completions,
    duplicateCount' = duplicateCount,
    clock' = clock,
    tokenCounter' = tokenCounter,
  }

  action failOutbox(m: str, w: str): bool = all {
    hasOutboxLease(m, w),
    deliveries.get(m) == 0,
    if (outboxAttempts.get(m) < MAX_ATTEMPTS) {
      all {
        outboxStatus' = outboxStatus.put(m, Ready),
        outboxLease' = outboxLease.put(m, 0),
        status' = status,
        inboxAttempts' = inboxAttempts,
        inboxToken' = inboxToken,
        inboxLease' = inboxLease,
        workerToken' = workerToken,
        outboxAttempts' = outboxAttempts,
        outboxToken' = outboxToken,
        completions' = completions,
        deliveries' = deliveries,
        duplicateCount' = duplicateCount,
        clock' = clock,
        tokenCounter' = tokenCounter,
      }
    } else {
      all {
        outboxStatus' = outboxStatus.put(m, Dead),
        outboxLease' = outboxLease.put(m, 0),
        status' = status,
        inboxAttempts' = inboxAttempts,
        inboxToken' = inboxToken,
        inboxLease' = inboxLease,
        workerToken' = workerToken,
        outboxAttempts' = outboxAttempts,
        outboxToken' = outboxToken,
        completions' = completions,
        deliveries' = deliveries,
        duplicateCount' = duplicateCount,
        clock' = clock,
        tokenCounter' = tokenCounter,
      }
    }
  }

  action step = {
    nondet m = MESSAGES.oneOf()
    nondet w = WORKERS.oneOf()
    any {
      tick,
      ingestNew(m),
      ingestDuplicate(m),
      claimInbox(m, w),
      completeInbox(m, w),
      failInbox(m, w),
      claimOutbox(m, w),
      deliverOutbox(m, w),
      failOutbox(m, w),
    }
  }

  // Safety invariants.
  invariant doneHasOutbox =
    MESSAGES.forall(m => (status.get(m) == Done) == (outboxStatus.get(m) != NoOutbox))

  invariant inboxCompletesAtMostOnce =
    MESSAGES.forall(m => completions.get(m) <= 1)

  invariant deliveryRecordedAtMostOnce =
    MESSAGES.forall(m => deliveries.get(m) <= 1)

  invariant sentHasOneDelivery =
    MESSAGES.forall(m => (outboxStatus.get(m) == Sent) == (deliveries.get(m) == 1))

  invariant inboxSessionOrder =
    MESSAGES.forall(m =>
      status.get(m) == Done implies
        MESSAGES.forall(n =>
          earlierSameSession(n, m) implies
            status.get(n) == Done or status.get(n) == Failed
        )
    )

  invariant outboxSessionOrder =
    MESSAGES.forall(m =>
      outboxStatus.get(m) == Sent implies
        MESSAGES.forall(n =>
          earlierSameSession(n, m) implies
            outboxStatus.get(n) == Sent or
            outboxStatus.get(n) == Dead or
            status.get(n) == Failed
        )
    )

  invariant attemptsBounded =
    MESSAGES.forall(m =>
      inboxAttempts.get(m) <= MAX_ATTEMPTS and outboxAttempts.get(m) <= MAX_ATTEMPTS
    )

  // Anti-vacuity witnesses.
  observation duplicateIngestObserved = duplicateCount > 0
  observation leaseReclaimed = MESSAGES.exists(m => inboxToken.get(m) >= 2)
  observation deliveryRetried = MESSAGES.exists(m => outboxAttempts.get(m) >= 2)
  observation messageDelivered = MESSAGES.exists(m => deliveries.get(m) == 1)
  observation failedMessageObserved = MESSAGES.exists(m => status.get(m) == Failed or outboxStatus.get(m) == Dead)

  run duplicateIngestTest = {
    init
      .then(ingestNew("m1"))
      .then(ingestDuplicate("m1"))
      .then(all {
        assert(duplicateCount == 1),
        assert(status.get("m1") == Received),
        stutter,
      })
  }

  run happyPathTest = {
    init
      .then(ingestNew("m1"))
      .then(ingestNew("m2"))
      .then(claimInbox("m1", "w1"))
      .then(completeInbox("m1", "w1"))
      .then(claimOutbox("m1", "w1"))
      .then(deliverOutbox("m1", "w1"))
      .then(claimInbox("m2", "w1"))
      .then(completeInbox("m2", "w1"))
      .then(claimOutbox("m2", "w1"))
      .then(deliverOutbox("m2", "w1"))
      .then(all {
        assert(deliveries.get("m1") == 1),
        assert(deliveries.get("m2") == 1),
        assert(outboxStatus.get("m2") == Sent),
        stutter,
      })
  }

  run staleWorkerRejectedTest = {
    init
      .then(ingestNew("m1"))
      .then(claimInbox("m1", "w1"))
      .then(tick)
      .then(tick)
      .then(claimInbox("m1", "w2"))
      .then(all {
        assert(hasInboxLease("m1", "w2")),
        assert(not(hasInboxLease("m1", "w1"))),
        assert(completions.get("m1") == 0),
        stutter,
      })
      .then(completeInbox("m1", "w2"))
      .then(all {
        assert(completions.get("m1") == 1),
        assert(outboxStatus.get("m1") == Ready),
        stutter,
      })
  }

  run sessionOrderTest = {
    init
      .then(ingestNew("m1"))
      .then(ingestNew("m2"))
      .then(all {
        assert(not(canClaimInbox("m2"))),
        stutter,
      })
      .then(claimInbox("m1", "w1"))
      .then(completeInbox("m1", "w1"))
      .then(claimInbox("m2", "w1"))
      .then(all {
        assert(status.get("m2") == Processing),
        stutter,
      })
  }

  run retryTest = {
    init
      .then(ingestNew("m1"))
      .then(claimInbox("m1", "w1"))
      .then(failInbox("m1", "w1"))
      .then(claimInbox("m1", "w2"))
      .then(completeInbox("m1", "w2"))
      .then(claimOutbox("m1", "w2"))
      .then(failOutbox("m1", "w2"))
      .then(claimOutbox("m1", "w1"))
      .then(deliverOutbox("m1", "w1"))
      .then(all {
        assert(inboxAttempts.get("m1") == 2),
        assert(outboxAttempts.get("m1") == 2),
        assert(deliveries.get("m1") == 1),
        assert(outboxStatus.get("m1") == Sent),
        stutter,
      })
  }
}