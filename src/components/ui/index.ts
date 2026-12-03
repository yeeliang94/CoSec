// The design system's shared parts (DESIGN.md "Shared parts"). Import from '@/components/ui'.
export { Dropdown, type DropdownOption, type DropdownProps } from './dropdown';
export { ListFilter, ShowMore, useShowMore, DayGroups } from './lists';
export { Message, StatusLine } from './message';
export { LoadLine, SaveError, DrawerActions } from './feedback';
export { Hint, CutText } from './hint';
export { BackLink, PageHeader, SectionHead, Empty } from './page';
export { Tabs, TabPanel, type TabItem } from './tabs';
export { StepList, type Step } from './step-list';
export { Drawer } from './drawer';
export { confirmAction } from '@/components/edit-guard';
export { Field, Pair, FileField } from './field';
export { Disclosure } from './disclosure';
export { ErrorList, type ErrorItem } from './error-list';
export { RowMenu, type RowMenuItem } from './menu';
export { Facts, type Fact } from './facts';
export {
  RecordUnavailable,
  NoCompanyAccess,
  hasNoCompanyAccess,
  unavailableFact,
  COMPANY_ACCESS_HREF,
  type RecordKind,
} from './access';
export { Icon } from './icon';
export { groupByDay, dayHeading, dayKey, timeOfDay, type DayGroup } from './day-groups';
export { showMoreText, toFixText, fileSize, acceptsFile, PAGE_STEP } from './list-logic';
export {
  checkForm,
  toFixHint,
  focusControl,
  fieldMessage,
  type FormProblem,
} from '@/components/form-validation';
export { Combobox, type ComboboxOption, type ComboboxProps } from './combobox';
export {
  filterOptions,
  exactUnique,
  settleQuery,
  pickOnLeave,
  type ComboboxResults,
} from './combobox-logic';
