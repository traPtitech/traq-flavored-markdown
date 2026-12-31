use serde::{Deserialize, Serialize};

#[markdown_definitions::constrained(range(min = 0, max = 16_777_215))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StampRgb(u32);

#[markdown_definitions::constrained(range(min = 0, max = StampHue::MAX))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StampHue(u16);

impl StampHue {
    pub const TURN: u16 = 360;
    const MAX: u16 = Self::TURN - 1;
}

#[markdown_definitions::constrained(range(min = 0.0, max = StampPercentage::MAX))]
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct StampPercentage(f64);

impl StampPercentage {
    pub const MAX: f64 = 100.0;
}

#[markdown_definitions::constrained(length(max = StampAnimations::MAX))]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct StampAnimations(Vec<StampAnimation>);

impl StampAnimations {
    pub const MAX: usize = 5;

    pub fn try_push(&mut self, animation: StampAnimation) -> Result<(), StampAnimation> {
        if self.0.len() >= Self::MAX {
            return Err(animation);
        }

        self.0.push(animation);
        Ok(())
    }
}

#[markdown_definitions::node(role = Inline)]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stamp {
    pub literal: String,
    pub kind: StampKind,
    pub effects: StampEffects,
}

/// Syntax and display data are parsed once, before any host renders the stamp.
#[markdown_definitions::payload]
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum StampKind {
    Normal {
        name: String,
    },
    User {
        name: String,
    },
    HexColor {
        rgb: StampRgb,
    },
    HexRgbaColor {
        rgba: u32,
    },
    HslColor {
        hue: StampHue,
        saturation: StampPercentage,
        lightness: StampPercentage,
    },
}

#[markdown_definitions::payload]
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StampEffects {
    pub animations: StampAnimations,
    pub size: StampSize,
}

macro_rules! animations {
    ($($variant:ident => $name:literal),+ $(,)?) => {
        #[markdown_definitions::payload]
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
        #[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
        pub enum StampAnimation {
            $(#[serde(rename = $name)] $variant),+
        }
        impl StampAnimation {
            /// Canonical contract name; input-only aliases belong to syntax.
            pub fn from_name(name: &str) -> Option<Self> {
                match name { $($name => Some(Self::$variant),)+ _ => None }
            }
            pub fn name(self) -> &'static str {
                match self { $(Self::$variant => $name),+ }
            }
        }
    };
}

animations! {
    Rotate => "rotate", RotateInv => "rotate-inv", Wiggle => "wiggle",
    Parrot => "parrot", Zoom => "zoom", Inversion => "inversion",
    Turn => "turn", TurnV => "turn-v", Happa => "happa", Pyon => "pyon",
    Flashy => "flashy", Pull => "pull", Atsumori => "atsumori",
    Stretch => "stretch", StretchV => "stretch-v", Conga => "conga",
    CongaInv => "conga-inv", Rainbow => "rainbow", Ascension => "ascension",
    Shake => "shake", Party => "party", Attract => "attract",
}

#[markdown_definitions::payload]
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "contracts", derive(schemars::JsonSchema))]
#[serde(rename_all = "kebab-case")]
pub enum StampSize {
    #[default]
    #[serde(rename = "none")]
    Normal,
    ExLarge,
    Large,
    Small,
}
