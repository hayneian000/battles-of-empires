## agent/sim-forest-sight - trees block sight, and armies cope with it

A battle in deep forest played like one in the open. The rule asked only what
ground the target stood on, so men on a forest road were shot at 119 m by a
line deep in the trees, and firing made a unit visible at any range.

- **Trees between two regiments hide them from each other.** They add up along
  the line of sight: oak, pine and coppice hide a regiment beyond about 45 to
  50 m, an orchard hardly at all, and a wood's edge still sees out.
- **The computer shares sightings.** A regiment knows what its friends see,
  but needs its own view to shoot. The commander closes to 36 m in thick woods
  instead of standing at 70 m with no shot.
- **An attacking army that sees nobody walks on**, each regiment in its own
  lane, until it finds the enemy. It used to stand still for four minutes.
- **Player attack orders close through trees** (review fix): a regiment
  ordered to attack a tree-hidden enemy keeps closing until the trees open,
  then stops and shoots, instead of waiting at 80% of musket range forever.
  Guns and parapet foot do not walk into a wood; their card reads
  "Holding fire - target hidden by trees".
