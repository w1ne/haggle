/// What the agent must do on one call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Brief {
    /// The other party's number. Empty for a fake phone in no-carrier mode.
    pub(crate) to: String,
    pub(crate) customer: String,
    pub(crate) job: String,
    pub(crate) email: Option<String>,
    pub(crate) best_offer: Option<String>,
    /// Contract changes to ask for. When not empty, the call is about terms, not a price.
    pub(crate) asks: Vec<String>,
    pub(crate) direction: Direction,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Direction {
    /// We call a business for a customer.
    Outbound,
    /// A customer rang us.
    Inbound,
}

impl Brief {
    pub(crate) fn inbound(from: String) -> Self {
        Self {
            to: from,
            customer: String::new(),
            job: String::new(),
            email: None,
            best_offer: None,
            asks: Vec::new(),
            direction: Direction::Inbound,
        }
    }

    pub(crate) fn is_inbound(&self) -> bool {
        self.direction == Direction::Inbound
    }
}
