import type { NavigatorScreenParams, RouteProp } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { CompositeNavigationProp } from "@react-navigation/native";

// Shared navigation parameter types for the mobile IDE.
//
// Every screen reads its params defensively (with fallbacks to the active
// workspace), so params are optional unless the screen cannot work without
// them. Keep these in sync with AppNavigator.tsx.

export interface AiRouteParams {
  projectId?: string;
  projectName?: string;
  activeFileId?: string;
  filePath?: string;
  fileContent?: string;
  selection?: { start: number; end: number };
  cursorOffset?: number;
}

export type MainTabParamList = {
  HomeTab: undefined;
  ProjectsTab: { openCreate?: boolean } | undefined;
  AITab: AiRouteParams | undefined;
  ActivityTab: undefined;
  ProfileTab: undefined;
};

export type RootStackParamList = {
  SignIn: undefined;
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  ProjectWorkspace: { projectId?: string } | undefined;
  FileExplorer: { projectId?: string; projectName?: string } | undefined;
  CodeEditor:
    | {
        projectId?: string;
        projectName?: string;
        fileId?: string;
        fileName?: string;
        filePath?: string;
        insertText?: string;
        insertOffset?: number;
        initialLine?: number;
      }
    | undefined;
  ProjectSearch: { projectId?: string; projectName?: string } | undefined;
  SourceControl: { projectId?: string; projectName?: string } | undefined;
  Preview:
    | { projectId?: string; projectName?: string; entryFileName?: string }
    | undefined;
  Terminal:
    | { projectId?: string; projectName?: string; sessionIndex?: number }
    | undefined;
};

/** Navigation prop for a screen that lives directly in the root stack. */
export type StackNavigation = NativeStackNavigationProp<RootStackParamList>;

/** Navigation prop for a tab screen that can also reach root-stack screens. */
export type TabNavigation<T extends keyof MainTabParamList> =
  CompositeNavigationProp<
    BottomTabNavigationProp<MainTabParamList, T>,
    NativeStackNavigationProp<RootStackParamList>
  >;

export type StackRoute<T extends keyof RootStackParamList> = RouteProp<
  RootStackParamList,
  T
>;

export type TabRoute<T extends keyof MainTabParamList> = RouteProp<
  MainTabParamList,
  T
>;
