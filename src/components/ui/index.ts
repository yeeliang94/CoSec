// The design system's shared parts (DESIGN.md "Shared parts"). Import from '@/components/ui'.
export { Dropdown, type DropdownOption, type DropdownProps } from './dropdown';
export { ListFilter, ShowMore, useShowMore, DayGroups } from './lists';
export { Message, StatusLine } from './message';
export { Hint, CutText } from './hint';
export { BackLink, PageHeader, SectionHead, Empty } from './page';
export { Tabs, TabPanel, type TabItem } from '@/components/tabs';
export { StepList, type Step } from './step-list';
export { Drawer } from './drawer';
export { Dialog, confirmAction } from './dialog';
export { Field, Pair, FileField } from './field';
export { Disclosure } from './disclosure';
export { ErrorList, type ErrorItem } from './error-list';
export { RowMenu, type RowMenuItem } from '@/components/menu';
export { Facts, type Fact } from './facts';
export {
  RecordUnavailable,
  NoCompanyAccess,
  hasNoCompanyAccess,
  unavailableFact,
  COMPANY_ACCESS_HREF,
  type RecordKind,
} from './access';
export { Icon } from '@/components/workspace';
export { groupByDay, dayHeading, dayKey, timeOfDay, type DayGroup } from './day-groups';
export { showMoreText, toFixText, fileSize, acceptsFile, PAGE_STEP } from './list-logic';
