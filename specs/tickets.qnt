module TicketFlow {
  pure val TICKETS: Set[str] = Set("t1", "t2")
  pure val EVENTS: Set[str] = Set("e1", "e2")
  pure val KADERS: Set[str] = Set("k1", "k2")
  pure val ACTORS: Set[str] = Set("k1", "k2", "warga")
  pure val SLA_STEPS: int = 2
  pure val MAX_TIME: int = 4

  type TicketStatus = Absent | New | Acked | Resolved

  var status: str -> TicketStatus
  var eventTicket: str -> str
  var assignee: str -> str
  var ackCount: str -> int
  var resolveCount: str -> int
  var escalated: str -> bool
  var clock: int

  action stutter = all {
    status' = status,
    eventTicket' = eventTicket,
    assignee' = assignee,
    ackCount' = ackCount,
    resolveCount' = resolveCount,
    escalated' = escalated,
    clock' = clock,
  }

  action init = all {
    status' = TICKETS.mapBy(_ => Absent),
    eventTicket' = EVENTS.mapBy(_ => ""),
    assignee' = TICKETS.mapBy(_ => ""),
    ackCount' = TICKETS.mapBy(_ => 0),
    resolveCount' = TICKETS.mapBy(_ => 0),
    escalated' = TICKETS.mapBy(_ => false),
    clock' = 0,
  }

  def ticketHasEvent(t: str): bool =
    EVENTS.exists(e => eventTicket.get(e) == t)

  def canCreate(t: str, e: str): bool =
    status.get(t) == Absent and
    eventTicket.get(e) == "" and
    not(ticketHasEvent(t))

  def canAck(t: str, k: str): bool =
    status.get(t) == New and KADERS.contains(k)

  def canResolve(t: str, k: str): bool =
    status.get(t) == Acked and assignee.get(t) == k

  def canEscalate(t: str): bool =
    status.get(t) == New and clock >= SLA_STEPS and not(escalated.get(t))

  action create(t: str, e: str): bool = all {
    canCreate(t, e),
    status' = status.put(t, New),
    eventTicket' = eventTicket.put(e, t),
    assignee' = assignee,
    ackCount' = ackCount,
    resolveCount' = resolveCount,
    escalated' = escalated,
    clock' = clock,
  }

  action ack(t: str, k: str): bool = all {
    canAck(t, k),
    status' = status.put(t, Acked),
    assignee' = assignee.put(t, k),
    ackCount' = ackCount.put(t, ackCount.get(t) + 1),
    eventTicket' = eventTicket,
    resolveCount' = resolveCount,
    escalated' = escalated,
    clock' = clock,
  }

  action resolve(t: str, k: str): bool = all {
    canResolve(t, k),
    status' = status.put(t, Resolved),
    resolveCount' = resolveCount.put(t, resolveCount.get(t) + 1),
    eventTicket' = eventTicket,
    assignee' = assignee,
    ackCount' = ackCount,
    escalated' = escalated,
    clock' = clock,
  }

  action escalate(t: str): bool = all {
    canEscalate(t),
    escalated' = escalated.put(t, true),
    status' = status,
    eventTicket' = eventTicket,
    assignee' = assignee,
    ackCount' = ackCount,
    resolveCount' = resolveCount,
    clock' = clock,
  }

  action tick = all {
    clock < MAX_TIME,
    clock' = clock + 1,
    status' = status,
    eventTicket' = eventTicket,
    assignee' = assignee,
    ackCount' = ackCount,
    resolveCount' = resolveCount,
    escalated' = escalated,
  }

  action step = {
    nondet t = TICKETS.oneOf()
    nondet e = EVENTS.oneOf()
    nondet k = ACTORS.oneOf()
    any {
      tick,
      create(t, e),
      ack(t, k),
      resolve(t, k),
      escalate(t),
    }
  }

  invariant oneTicketPerEvent =
    EVENTS.forall(e1 =>
      EVENTS.forall(e2 =>
        eventTicket.get(e1) != "" and
        eventTicket.get(e1) == eventTicket.get(e2)
        implies e1 == e2
      )
    )

  invariant ticketHasOneEvent =
    TICKETS.forall(t => status.get(t) != Absent implies ticketHasEvent(t))

  invariant ackAtMostOnce = TICKETS.forall(t => ackCount.get(t) <= 1)
  invariant resolveAtMostOnce = TICKETS.forall(t => resolveCount.get(t) <= 1)

  invariant resolvedNeedsAckAndResolve =
    TICKETS.forall(t =>
      status.get(t) == Resolved implies
        ackCount.get(t) == 1 and resolveCount.get(t) == 1
    )

  invariant ackedHasKader =
    TICKETS.forall(t =>
      (status.get(t) == Acked or status.get(t) == Resolved) implies
        KADERS.contains(assignee.get(t))
    )

  invariant noResolveWithoutAck =
    TICKETS.forall(t => resolveCount.get(t) <= ackCount.get(t))

  invariant escalationOnlyAfterSla =
    TICKETS.forall(t => escalated.get(t) implies clock >= SLA_STEPS)

  observation ticketCreated = TICKETS.exists(t => status.get(t) != Absent)
  observation ticketAcked = TICKETS.exists(t => ackCount.get(t) == 1)
  observation ticketResolved = TICKETS.exists(t => status.get(t) == Resolved)
  observation slaEscalated = TICKETS.exists(t => escalated.get(t))

  run happyPathTest = {
    init
      .then(create("t1", "e1"))
      .then(ack("t1", "k1"))
      .then(resolve("t1", "k1"))
      .then(all {
        assert(status.get("t1") == Resolved),
        assert(ackCount.get("t1") == 1),
        assert(resolveCount.get("t1") == 1),
        stutter,
      })
  }

  run duplicateCreateGuardTest = {
    init
      .then(create("t1", "e1"))
      .then(all {
        assert(not(canCreate("t1", "e1"))),
        assert(not(canCreate("t2", "e1"))),
        stutter,
      })
  }

  run ackAuthorizationGuardTest = {
    init
      .then(create("t1", "e1"))
      .then(all {
        assert(not(canAck("t1", "warga"))),
        assert(canAck("t1", "k1")),
        stutter,
      })
      .then(ack("t1", "k1"))
      .then(all {
        assert(not(canAck("t1", "k2"))),
        assert(canResolve("t1", "k1")),
        assert(not(canResolve("t1", "k2"))),
        stutter,
      })
  }

  run slaTest = {
    init
      .then(create("t1", "e1"))
      .then(tick)
      .then(tick)
      .then(escalate("t1"))
      .then(all {
        assert(escalated.get("t1")),
        assert(status.get("t1") == New),
        stutter,
      })
  }
}